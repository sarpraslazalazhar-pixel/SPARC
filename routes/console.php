<?php

use App\Http\Controllers\WorkspaceV3Controller;
use App\Jobs\GenerateStrategyDigestJob;
use App\Jobs\RefreshTrendsJob;
use App\Models\InstagramSchedule;
use App\Models\YouTubeConnection;
use App\Models\YouTubeSchedule;
use App\Services\ContentAnalyzerService;
use App\Services\HaloApuClientService;
use App\Services\InstagramGraphService;
use App\Services\TrendFinderService;
use App\Services\YouTubeApiService;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;
use Illuminate\Support\Facades\Schema;

Artisan::command('inspire', function (): void {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('instagram:sync-metrics', function (InstagramGraphService $service): int {
    if (! $service->isConfigured()) {
        $this->warn('Instagram Graph API belum dikonfigurasi, sinkronisasi dilewati.');

        return 0;
    }

    $result = $service->syncAndAutoImportRecentMedia(100, true);

    if (! ($result['success'] ?? false)) {
        $this->error($result['error'] ?? 'Terjadi kesalahan saat sinkronisasi metrik Instagram.');

        return 1;
    }

    $service->syncRecentComments(25);
    $service->syncAccountProfileAndInsights();

    $this->info(sprintf(
        'Berhasil menyinkronkan %d konten Instagram (%d postingan baru diimpor).',
        $result['synced_count'],
        $result['imported_count'] ?? 0
    ));

    return 0;
})->purpose('Sinkronisasi metrik performa, komentar publik, dan Account Insights Instagram');

Artisan::command('instagram:sync-archive', function (InstagramGraphService $service): int {
    if (! $service->isConfigured()) {
        $this->warn('Instagram Graph API belum dikonfigurasi, sinkronisasi arsip dilewati.');

        return 0;
    }

    $result = $service->syncAndAutoImportRecentMedia(0, true, null, false, false);

    if (! ($result['success'] ?? false)) {
        $this->error($result['error'] ?? 'Terjadi kesalahan saat menarik arsip Instagram.');

        return 1;
    }

    $this->info(sprintf(
        'Arsip Instagram selesai: %d konten diperbarui (%d postingan baru diimpor).',
        $result['synced_count'],
        $result['imported_count'] ?? 0
    ));

    return 0;
})->purpose('Tarik seluruh arsip postingan Instagram ke database secara cepat (tanpa menguras kuota insights)');

Artisan::command('instagram:process-scheduled', function (InstagramGraphService $service): int {
    if (! Schema::hasTable('instagram_schedules')) {
        return 0;
    }

    $dueSchedules = InstagramSchedule::query()
        ->whereIn('status', ['queued', 'processing'])
        ->where(function ($q): void {
            $q->whereNull('scheduled_at')
                ->orWhere('scheduled_at', '<=', now());
        })
        ->orderBy('scheduled_at')
        ->limit(15)
        ->get();

    if ($dueSchedules->isEmpty()) {
        $this->info('Tidak ada jadwal Auto-Publish Instagram yang jatuh tempo.');

        return 0;
    }

    if (! $service->isConfigured()) {
        $this->warn('Instagram Graph API belum dikonfigurasi.');

        return 1;
    }

    $publishedCount = 0;
    $processingCount = 0;
    $failedCount = 0;

    foreach ($dueSchedules as $schedule) {
        $res = $service->publishSchedule($schedule);
        $status = $res['status'] ?? 'failed';
        if ($status === 'published') {
            $publishedCount++;
        } elseif ($status === 'processing') {
            $processingCount++;
        } else {
            $failedCount++;
        }
    }

    $this->info(sprintf(
        'Auto-Publish Instagram: %d tayang, %d sedang diproses Meta, %d gagal.',
        $publishedCount,
        $processingCount,
        $failedCount
    ));

    return 0;
})->purpose('Eksekusi otomatis antrean jadwal publikasi Instagram yang jatuh tempo');

Artisan::command('instagram:refresh-token', function (InstagramGraphService $service): int {
    $res = $service->refreshTokenIfExpiring(14, false);

    if (! ($res['success'] ?? false)) {
        $this->warn($res['error'] ?? 'Token belum dapat diperbarui.');

        return 0;
    }

    if ($res['refreshed'] ?? false) {
        $service->inspectTokenPermissions();
        $this->info('Long-Lived Token Instagram berhasil diperpanjang otomatis 60 hari ke depan.');
    } else {
        $this->info(sprintf('Token Instagram masih sehat (%s hari tersisa).', $res['days_remaining'] ?? '—'));
    }

    return 0;
})->purpose('Perpanjangan otomatis Long-Lived Token Instagram sebelum kedaluwarsa');

Artisan::command('haloapu:sync-tickets', function (HaloApuClientService $service): int {
    $this->info('Memulai sinkronisasi tiket HaloAPU...');
    try {
        $count = $service->syncTickets();
        $this->info("Sinkronisasi berhasil: {$count} tiket diperbarui.");

        return 0;
    } catch (Throwable $e) {
        $this->error("Gagal sinkronisasi HaloAPU: {$e->getMessage()}");

        return 1;
    }
})->purpose('Sinkronisasi berkala tiket Humas dari antrean REST API HaloAPU');

Artisan::command('instagram:deduplicate', function (): int {
    $stats = WorkspaceV3Controller::deduplicateInstagramContentItems();
    $this->info(sprintf(
        "Deduplikasi selesai:\n- Grup duplikat ditemukan: %d\n- Baris duplikat dihapus: %d\n- Postingan IG unik di SPARC: %d\n- Konten manual/non-IG: %d\n- Total baris content_items aktif: %d",
        $stats['duplicate_groups'],
        $stats['removed_rows'],
        $stats['unique_ig_posts'],
        $stats['manual_non_ig_posts'],
        $stats['total_posts']
    ));

    return 0;
})->purpose('Bersihkan duplikat postingan Instagram (ig_media_id ganda) dan hitung total unik');

Artisan::command('trends:refresh', function (TrendFinderService $service): int {
    if (! $service->isConfigured()) {
        $this->warn('Gemini API key belum dikonfigurasi, refresh tren dilewati.');

        return 0;
    }

    RefreshTrendsJob::dispatch();

    $this->info('Pencarian tren dikirim ke antrean. Hasilnya akan muncul di halaman Tren.');

    return 0;
})->purpose('Cari tren konten media sosial terbaru dengan AI dan simpan ke halaman Tren');

Schedule::command('instagram:process-scheduled')->everyMinute()->withoutOverlapping();
Schedule::command('instagram:sync-metrics')->everyThirtyMinutes()->withoutOverlapping();
Schedule::command('instagram:refresh-token')->dailyAt('02:00')->withoutOverlapping();
Schedule::command('haloapu:sync-tickets')->everyFifteenMinutes()->withoutOverlapping();
Schedule::command('trends:refresh')->dailyAt('05:00')->withoutOverlapping();

Artisan::command('youtube:sync-metrics', function (YouTubeApiService $service): int {
    if (! $service->isConfigured()) {
        $this->warn('YouTube OAuth belum dikonfigurasi, sinkronisasi dilewati.');

        return 0;
    }

    $result = $service->syncVideosBatch(50, 'smart');
    if (! ($result['success'] ?? false)) {
        $this->error($result['error'] ?? 'Terjadi kesalahan saat sinkronisasi video YouTube.');

        return 1;
    }

    $service->syncVideoAnalyticsBatch(50);
    $savedInsights = YouTubeConnection::current()->channel_insights ?? [];
    $savedPreset = is_array($savedInsights) && ! empty($savedInsights['date_preset'])
        ? (string) $savedInsights['date_preset']
        : null;
    $savedFrom = $savedPreset === 'custom' ? ($savedInsights['date_from'] ?? null) : null;
    $savedTo = $savedPreset === 'custom' ? ($savedInsights['date_to'] ?? null) : null;
    $service->syncChannelProfileAndAnalytics(28, $savedFrom, $savedTo, $savedPreset);
    $service->syncExtendedAnalytics(28, $savedFrom, $savedTo, $savedPreset);
    $service->syncPlaylists();

    $this->info(sprintf(
        'Berhasil menyinkronkan %d video YouTube (%d video baru diimpor).',
        $result['synced_count'],
        $result['imported_count'] ?? 0
    ));

    return 0;
})->purpose('Sinkronisasi metrik performa, watch time, profil, perangkat, dan playlist YouTube');

Artisan::command('youtube:sync-all', function (YouTubeApiService $service): int {
    if (! $service->isConfigured()) {
        $this->warn('YouTube OAuth belum dikonfigurasi, sinkronisasi penuh dilewati.');

        return 0;
    }

    $totalSynced = 0;
    $totalImported = 0;
    $cursor = null;
    $batches = 0;

    do {
        $batches++;
        $res = $service->syncVideosBatch(50, 'archive', $cursor, $batches === 1);
        if (! ($res['success'] ?? false)) {
            $this->error($res['error'] ?? 'Gagal menarik arsip video YouTube.');

            return 1;
        }
        $totalSynced += (int) ($res['synced_count'] ?? 0);
        $totalImported += (int) ($res['imported_count'] ?? 0);
        $cursor = $res['next_cursor'] ?? null;
    } while (! empty($res['has_more']) && $batches < 200);

    $watchUpdated = 0;
    $watchBatches = 0;
    do {
        $watchBatches++;
        $anaRes = $service->syncVideoAnalyticsBatch(50);
        if (! ($anaRes['success'] ?? false)) {
            break;
        }
        $watchUpdated += (int) ($anaRes['updated_count'] ?? 0);
        $remaining = (int) ($anaRes['remaining_count'] ?? 0);
    } while ($remaining > 0 && ($anaRes['updated_count'] ?? 0) > 0 && $watchBatches < 100);

    $savedInsights = YouTubeConnection::current()->channel_insights ?? [];
    $savedPreset = is_array($savedInsights) && ! empty($savedInsights['date_preset'])
        ? (string) $savedInsights['date_preset']
        : null;
    $savedFrom = $savedPreset === 'custom' ? ($savedInsights['date_from'] ?? null) : null;
    $savedTo = $savedPreset === 'custom' ? ($savedInsights['date_to'] ?? null) : null;

    $service->syncChannelProfileAndAnalytics(28, $savedFrom, $savedTo, $savedPreset);
    $service->syncDemographicsAndTraffic(90, $savedFrom, $savedTo, $savedPreset);
    $service->syncExtendedAnalytics(28, $savedFrom, $savedTo, $savedPreset);
    $service->syncPlaylists();

    $this->info(sprintf(
        'Sinkronisasi penuh YouTube selesai: %d video (%d baru), %d watch time diperbarui.',
        $totalSynced,
        $totalImported,
        $watchUpdated
    ));

    return 0;
})->purpose('Tarik seluruh arsip video, watch time, analitik lanjutan, dan playlist YouTube');

Artisan::command('youtube:sync-archive', function (YouTubeApiService $service): int {
    if (! $service->isConfigured()) {
        $this->warn('YouTube OAuth belum dikonfigurasi, sinkronisasi arsip dilewati.');

        return 0;
    }

    $totalSynced = 0;
    $totalImported = 0;
    $cursor = null;
    $batches = 0;

    do {
        $batches++;
        $res = $service->syncVideosBatch(50, 'archive', $cursor, $batches === 1);
        if (! ($res['success'] ?? false)) {
            $this->error($res['error'] ?? 'Gagal menarik arsip video YouTube.');

            return 1;
        }
        $totalSynced += (int) ($res['synced_count'] ?? 0);
        $totalImported += (int) ($res['imported_count'] ?? 0);
        $cursor = $res['next_cursor'] ?? null;
    } while (! empty($res['has_more']) && $batches < 100);

    $this->info(sprintf(
        'Arsip YouTube selesai: %d video diperbarui (%d video baru diimpor).',
        $totalSynced,
        $totalImported
    ));

    return 0;
})->purpose('Tarik seluruh arsip video YouTube ke database secara bertahap');

Artisan::command('youtube:process-scheduled', function (YouTubeApiService $service): int {
    if (! Schema::hasTable('youtube_schedules')) {
        return 0;
    }

    $dueQueued = YouTubeSchedule::query()
        ->where('status', 'queued')
        ->where(function ($q): void {
            $q->whereNull('scheduled_at')
                ->orWhere('scheduled_at', '<=', now());
        })
        ->orderBy('scheduled_at')
        ->limit(10)
        ->get();

    $published = 0;
    $failed = 0;

    if ($dueQueued->isNotEmpty()) {
        if (! $service->isConfigured()) {
            $this->warn('YouTube OAuth belum dikonfigurasi.');

            return 1;
        }

        foreach ($dueQueued as $schedule) {
            $res = $service->publishSchedule($schedule);
            if ($res['success'] ?? false) {
                $published++;
            } else {
                $failed++;
            }
        }
    }

    $reconciled = $service->reconcileScheduledVideos();
    $published += $reconciled['published'];
    $failed += $reconciled['failed'];

    $this->info(sprintf(
        'Auto-Publish YouTube: %d tayang, %d menunggu jadwal native, %d gagal.',
        $published,
        $reconciled['pending'],
        $failed
    ));

    return 0;
})->purpose('Eksekusi antrean upload & rekonsiliasi video terjadwal YouTube');

Artisan::command('youtube:refresh-token', function (YouTubeApiService $service): int {
    if (! $service->isConfigured()) {
        $this->warn('YouTube OAuth belum dikonfigurasi.');

        return 0;
    }

    $res = $service->refreshAccessToken();
    if (! ($res['success'] ?? false)) {
        $this->warn($res['error'] ?? 'Access token YouTube belum dapat diperbarui.');

        return 0;
    }

    $service->inspectTokenScopes($res['access_token'] ?? null);
    $this->info('Access token Google OAuth YouTube berhasil diperbarui.');

    return 0;
})->purpose('Verifikasi dan perbarui access token Google OAuth YouTube');

Schedule::command('youtube:process-scheduled')->everyFiveMinutes()->withoutOverlapping();
Schedule::command('youtube:sync-metrics')->hourly()->withoutOverlapping();
Schedule::command('youtube:refresh-token')->dailyAt('02:15')->withoutOverlapping();

Artisan::command('ai:strategy-digest', function (ContentAnalyzerService $analyzer): int {
    if (! $analyzer->isConfigured()) {
        $this->warn('Kredensial AI belum dikonfigurasi, ringkasan strategi dilewati.');

        return 0;
    }

    GenerateStrategyDigestJob::dispatch();

    $this->info('Ringkasan strategi AI dikirim ke antrean. Hasilnya muncul di widget Dashboard.');

    return 0;
})->purpose('Buat ringkasan strategi konten AI untuk periode berjalan');

Schedule::command('ai:strategy-digest')->weeklyOn(1, '04:30')->withoutOverlapping();
