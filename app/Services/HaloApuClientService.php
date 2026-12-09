<?php

namespace App\Services;

use App\Models\ContentItem;
use App\Models\HaloApuConnection;
use App\Models\HaloApuSyncLog;
use App\Models\HaloApuTicket;
use App\Models\Role;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;

class HaloApuClientService
{
    /**
     * Create authenticated HTTP client directed at HaloAPU S2S REST API.
     */
    protected function client(): PendingRequest
    {
        $conn = HaloApuConnection::current();
        $token = (string) ($conn->api_token ?: config('services.haloapu.api_token', ''));

        return Http::withToken($token)
            ->timeout(15)
            ->withoutRedirecting()
            ->retry(2, 300)
            ->acceptJson();
    }

    /**
     * Test handshake with HaloAPU /api/integrations/sparc/ping.
     *
     * @return array{success: bool, latency_ms: int, message: string}
     */
    public function testConnection(): array
    {
        $conn = HaloApuConnection::current();
        $baseUrl = rtrim((string) ($conn->base_url ?: config('services.haloapu.base_url', '')), '/');

        if (empty($baseUrl)) {
            return [
                'success' => false,
                'latency_ms' => 0,
                'message' => 'Base URL HaloAPU belum dikonfigurasi.',
            ];
        }

        $start = microtime(true);
        try {
            app(UrlSafetyValidator::class)->assertSafeOrFail($baseUrl);
            $response = $this->client()->get("{$baseUrl}/api/integrations/sparc/ping");
            $latency = (int) round((microtime(true) - $start) * 1000);

            if ($response->successful()) {
                $conn->update([
                    'last_status' => 'connected',
                    'last_error' => null,
                ]);

                HaloApuSyncLog::create([
                    'direction' => 'outbound_push',
                    'event_type' => 'ping',
                    'status' => 'success',
                    'fetched_count' => 0,
                    'latency_ms' => $latency,
                    'http_status' => $response->status(),
                    'note' => 'Test connection ke HaloAPU berhasil.',
                ]);

                return [
                    'success' => true,
                    'latency_ms' => $latency,
                    'message' => "Koneksi berhasil (HTTP {$response->status()}, latency {$latency}ms).",
                ];
            }

            $conn->update([
                'last_status' => 'error',
                'last_error' => "HTTP {$response->status()}: ".Str::limit($response->body(), 100),
            ]);

            return [
                'success' => false,
                'latency_ms' => $latency,
                'message' => "HaloAPU merespons dengan HTTP {$response->status()}.",
            ];
        } catch (\Throwable $e) {
            Log::warning('HaloAPU testConnection error: '.$e->getMessage());
            $latency = (int) round((microtime(true) - $start) * 1000);
            $conn->update([
                'last_status' => 'error',
                'last_error' => 'Koneksi gagal diverifikasi.',
            ]);

            return [
                'success' => false,
                'latency_ms' => $latency,
                'message' => 'Gagal terhubung ke HaloAPU. Periksa URL endpoint dan konektivitas jaringan.',
            ];
        }
    }

    /**
     * Pull tickets from HaloAPU REST API and upsert into haloapu_tickets table.
     */
    public function syncTickets(?string $updatedSince = null): int
    {
        $conn = HaloApuConnection::current();
        $baseUrl = rtrim((string) ($conn->base_url ?: config('services.haloapu.base_url', '')), '/');

        if (empty($baseUrl)) {
            throw new RuntimeException('Base URL HaloAPU belum dikonfigurasi.');
        }

        app(UrlSafetyValidator::class)->assertSafeOrFail($baseUrl);

        $params = ['per_page' => 100];
        if ($updatedSince) {
            $params['updated_since'] = $updatedSince;
        }

        $start = microtime(true);
        $response = $this->client()->get("{$baseUrl}/api/integrations/sparc/tickets", $params);
        $latency = (int) round((microtime(true) - $start) * 1000);

        if (! $response->successful()) {
            HaloApuSyncLog::create([
                'direction' => 'manual_pull',
                'event_type' => 'tickets.pull',
                'status' => 'failed',
                'latency_ms' => $latency,
                'http_status' => $response->status(),
                'note' => "Gagal pull tiket: HTTP {$response->status()}",
            ]);

            throw new RuntimeException("Gagal mengambil data dari HaloAPU (HTTP {$response->status()}).");
        }

        /** @var array<int, array<string, mixed>> $data */
        $data = $response->json('data') ?? [];
        $savedCount = 0;

        foreach ($data as $t) {
            $hatId = $t['haloapuTicketId'] ?? null;
            if (! $hatId) {
                continue;
            }

            $existingTicket = HaloApuTicket::where('haloapu_ticket_id', $hatId)->first();
            $incomingDeliverable = trim((string) ($t['deliverableUrl'] ?? $t['deliverable_url'] ?? ''));
            $safeDeliverable = $incomingDeliverable !== ''
                && app(UrlSafetyValidator::class)->validateExternalUrl($incomingDeliverable)['safe']
                ? $incomingDeliverable
                : $existingTicket?->deliverable_url;

            /** @var HaloApuTicket $ticket */
            $ticket = HaloApuTicket::updateOrCreate(
                ['haloapu_ticket_id' => $hatId],
                [
                    'raw_ticket_id' => (int) ($t['rawTicketId'] ?? 0),
                    'source_type' => $t['sourceType'] ?? 'video_reels',
                    'sub_unit_name' => $t['subUnitName'] ?? '',
                    'title' => $t['title'] ?? 'Tiket #'.$hatId,
                    'brief' => $t['brief'] ?? '',
                    'requester_name' => $t['requesterName'] ?? '',
                    'requester_unit' => $t['requesterUnit'] ?? '',
                    'requester_whatsapp' => $t['requesterWhatsapp'] ?? '',
                    'requester_avatar' => $t['requesterAvatar'] ?? null,
                    'assigned_operator_name' => $t['assignedOperatorName'] ?? null,
                    'priority' => $t['priority'] ?? 'Sedang',
                    'target_date' => $t['targetDate'] ?? null,
                    'haloapu_status' => $t['haloapuStatus'] ?? 'open',
                    'deliverable_url' => $safeDeliverable,
                    'revision_count' => (int) ($t['revisionCount'] ?? 0),
                    'is_result_accepted' => (bool) ($t['isResultAccepted'] ?? false),
                    'is_sla_breached' => (bool) ($t['isSlaBreached'] ?? false),
                    'sla_response_deadline' => ! empty($t['slaResponseDeadline']) ? Carbon::parse($t['slaResponseDeadline']) : null,
                    'sla_resolution_deadline' => ! empty($t['slaResolutionDeadline']) ? Carbon::parse($t['slaResolutionDeadline']) : null,
                    'form_snapshot' => $t['formSnapshot'] ?? [],
                    'attachments_payload' => $t['attachments'] ?? [],
                    'logs_payload' => $t['logs'] ?? [],
                    'haloapu_created_at' => ! empty($t['createdAt']) ? Carbon::parse($t['createdAt']) : now(),
                    'last_synced_at' => now(),
                ]
            );
            if (! $ticket->content_item_id && $ticket->sync_status !== 'ignored') {
                $this->autoConvertToInbox($ticket, keepPendingSyncStatus: true);
            } elseif ($ticket->content_item_id && ! empty($ticket->assigned_operator_name)) {
                $linked = ContentItem::find($ticket->content_item_id);
                if ($linked && in_array($linked->pic_name, ['', 'Belum Ditugaskan'], true)) {
                    $linked->update(['pic_name' => $ticket->assigned_operator_name]);
                }
            }
            $savedCount++;
        }

        $conn->update([
            'last_synced_at' => now(),
            'last_status' => 'connected',
            'last_error' => null,
        ]);

        HaloApuSyncLog::create([
            'direction' => 'manual_pull',
            'event_type' => 'tickets.pull',
            'status' => 'success',
            'fetched_count' => $savedCount,
            'latency_ms' => $latency,
            'http_status' => $response->status(),
            'note' => "Sinkronisasi berhasil: {$savedCount} tiket diperbarui.",
        ]);

        return $savedCount;
    }

    /**
     * Build standard ContentItem attributes derived from a synced HaloApuTicket.
     *
     * @return array<string, mixed>
     */
    public function buildContentAttributesFromTicket(
        HaloApuTicket $ticket,
        string $status = 'inbox',
        ?string $publishedUrl = null,
        ?string $fallbackPicName = null
    ): array {
        $format = match ($ticket->source_type) {
            'video_reels' => 'reels_shorts',
            'desain_feed' => 'carousel_feed',
            default => 'single_feed',
        };

        $priority = match ($ticket->priority) {
            'Urgen' => 'critical',
            'Tinggi' => 'tinggi',
            'Rendah' => 'rendah',
            default => 'normal',
        };

        $targetDate = $ticket->target_date?->toDateString() ?? now()->addDays(5)->toDateString();

        return [
            'title' => $ticket->title ?: "Permohonan Tiket #{$ticket->haloapu_ticket_id}",
            'ticket_id' => $ticket->haloapu_ticket_id,
            'platform' => 'instagram',
            'format' => $format,
            'pillar' => 'edukasi',
            'pic_name' => $ticket->assigned_operator_name ?: ($fallbackPicName ?: 'Belum Ditugaskan'),
            'pic_role' => 'creator',
            'pic_avatar' => '',
            'priority' => $priority,
            'production_deadline' => $targetDate,
            'publish_date' => $targetDate,
            'publish_time' => '10:00',
            'campaign_title' => 'Permohonan Layanan HaloAPU',
            'brief' => $ticket->brief,
            'status' => $status,
            'published_url' => $publishedUrl,
            'created_by' => auth()->id() ?? 1,
        ];
    }

    /**
     * Automatically convert an incoming HaloAPU ticket directly into a Content Planner Inbox item.
     */
    public function autoConvertToInbox(HaloApuTicket $ticket, bool $keepPendingSyncStatus = true): ?ContentItem
    {
        if ($ticket->sync_status === 'ignored') {
            return null;
        }

        if ($ticket->content_item_id && $existing = ContentItem::find($ticket->content_item_id)) {
            return $existing;
        }

        $existingByTicketId = ContentItem::where('ticket_id', $ticket->haloapu_ticket_id)->first();
        if ($existingByTicketId) {
            $ticket->update(['content_item_id' => $existingByTicketId->id]);

            return $existingByTicketId;
        }

        /** @var ContentItem $item */
        $item = ContentItem::create($this->buildContentAttributesFromTicket($ticket));

        $item->history()->create([
            'from_status' => null,
            'to_status' => 'inbox',
            'actor' => 'HaloAPU Real-Time',
            'note' => "Tiket #{$ticket->haloapu_ticket_id} dari pemohon {$ticket->requester_name} otomatis masuk ke Inbox Content Planner.",
        ]);

        $ticket->update([
            'content_item_id' => $item->id,
            'sync_status' => $keepPendingSyncStatus ? ($ticket->sync_status ?: 'pending') : 'converted',
        ]);

        // Push real-time notification to session if active
        if (request()->hasSession()) {
            $session = request()->session();
            $notifs = $session->get('sparc_v3.notifications', []);
            array_unshift($notifs, [
                'id' => 'notif-'.Str::lower(Str::random(6)),
                'type' => 'info',
                'title' => 'Tiket Masuk HaloAPU',
                'message' => "Permohonan \"{$item->title}\" (#{$ticket->haloapu_ticket_id}) otomatis masuk ke Inbox Planner.",
                'timestamp' => 'Baru saja',
                'createdAt' => now()->toIso8601String(),
                'readAt' => null,
                'link' => '/content',
            ]);
            $session->put('sparc_v3.notifications', array_slice($notifs, 0, 30));
        }

        return $item;
    }

    /**
     * Push status change to HaloAPU.
     */
    public function pushTicketStatus(
        HaloApuTicket $ticket,
        string $status,
        ?string $catatan = null,
        ?string $deliverableUrl = null
    ): void {
        $conn = HaloApuConnection::current();
        $baseUrl = rtrim((string) ($conn->base_url ?: config('services.haloapu.base_url', '')), '/');

        if (empty($baseUrl)) {
            return;
        }

        try {
            app(UrlSafetyValidator::class)->assertSafeOrFail($baseUrl);
        } catch (\Throwable $e) {
            Log::warning("Blocked unsafe HaloAPU URL on pushTicketStatus: {$e->getMessage()}");

            return;
        }

        $id = $ticket->raw_ticket_id ?: str_replace('-', '', $ticket->haloapu_ticket_id);
        $payload = [
            'status' => $status,
            'catatan' => $catatan ?? "Pembaruan status dari SPARC: {$status}",
            'deliverable_url' => $deliverableUrl,
            'actor_name' => auth()->user()?->name ?? 'SPARC System',
            'actor_email' => auth()->user()?->email,
        ];

        $start = microtime(true);
        try {
            $response = $this->client()->post("{$baseUrl}/api/integrations/sparc/tickets/{$id}/status", $payload);
            $latency = (int) round((microtime(true) - $start) * 1000);

            if ($response->successful()) {
                $ticket->update([
                    'haloapu_status' => $status,
                    'last_synced_at' => now(),
                ]);

                HaloApuSyncLog::create([
                    'direction' => 'outbound_push',
                    'event_type' => 'ticket.status_push',
                    'status' => 'success',
                    'fetched_count' => 1,
                    'latency_ms' => $latency,
                    'http_status' => $response->status(),
                    'note' => "Status tiket #{$ticket->haloapu_ticket_id} diubah ke {$status}.",
                ]);
            } else {
                HaloApuSyncLog::create([
                    'direction' => 'outbound_push',
                    'event_type' => 'ticket.status_push',
                    'status' => 'failed',
                    'latency_ms' => $latency,
                    'http_status' => $response->status(),
                    'note' => "Gagal push status: HTTP {$response->status()}",
                ]);
            }
        } catch (\Throwable $e) {
            Log::error("Gagal push status tiket #{$ticket->haloapu_ticket_id} ke HaloAPU: ".$e->getMessage());
        }
    }

    /**
     * Push a comment/reply note to HaloAPU ticket.
     */
    public function pushTicketReply(HaloApuTicket $ticket, string $catatan): void
    {
        $conn = HaloApuConnection::current();
        $baseUrl = rtrim((string) ($conn->base_url ?: config('services.haloapu.base_url', '')), '/');

        if (empty($baseUrl)) {
            return;
        }

        try {
            app(UrlSafetyValidator::class)->assertSafeOrFail($baseUrl);
        } catch (\Throwable $e) {
            Log::warning("Blocked unsafe HaloAPU URL on pushTicketReply: {$e->getMessage()}");

            return;
        }

        $id = $ticket->raw_ticket_id ?: str_replace('-', '', $ticket->haloapu_ticket_id);
        $payload = [
            'catatan' => $catatan,
            'actor_name' => auth()->user()?->name ?? 'Tim Humas (SPARC)',
            'actor_email' => auth()->user()?->email,
        ];

        try {
            $this->client()->post("{$baseUrl}/api/integrations/sparc/tickets/{$id}/reply", $payload);
        } catch (\Throwable $e) {
            Log::error("Gagal mengirim balasan tiket #{$ticket->haloapu_ticket_id}: ".$e->getMessage());
        }
    }

    /**
     * Proxy stream attachment binary from HaloAPU without public URL exposure.
     */
    public function streamAttachment(HaloApuTicket $ticket, string|int $attachmentId): Response
    {
        $conn = HaloApuConnection::current();
        $baseUrl = rtrim((string) ($conn->base_url ?: config('services.haloapu.base_url', '')), '/');

        if (empty($baseUrl)) {
            abort(404, 'Integrasi HaloAPU belum aktif.');
        }

        try {
            app(UrlSafetyValidator::class)->assertSafeOrFail($baseUrl);
        } catch (\Throwable) {
            abort(422, 'Base URL HaloAPU tidak memenuhi kebijakan keamanan.');
        }

        $cleanAttachmentId = trim((string) $attachmentId);
        if (preg_match('/^[A-Za-z0-9_-]{1,80}$/', $cleanAttachmentId) !== 1) {
            abort(404, 'Identifier lampiran tidak valid.');
        }

        $token = (string) ($conn->api_token ?: config('services.haloapu.api_token', ''));

        $attachments = (array) ($ticket->attachments_payload ?? []);
        $target = collect($attachments)->firstWhere('id', $cleanAttachmentId)
            ?? (ctype_digit($cleanAttachmentId) ? collect($attachments)->firstWhere('id', (int) $cleanAttachmentId) : null);

        if (! is_array($target)) {
            abort(404, 'Lampiran tidak terdaftar pada tiket ini.');
        }

        $fileName = basename((string) ($target['fileName'] ?? 'attachment'));
        $extension = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
        $fallbackMime = match ($extension) {
            'jpg', 'jpeg' => 'image/jpeg',
            'png' => 'image/png',
            'gif' => 'image/gif',
            'webp' => 'image/webp',
            'pdf' => 'application/pdf',
            'mp4' => 'video/mp4',
            'mov' => 'video/quicktime',
            default => 'application/octet-stream',
        };

        $safeInlineMimes = [
            'image/jpeg',
            'image/png',
            'image/gif',
            'image/webp',
            'application/pdf',
            'video/mp4',
            'video/quicktime',
        ];

        try {
            $resp = Http::withToken($token)
                ->timeout(30)
                ->withoutRedirecting()
                ->withHeaders(['Accept' => '*/*'])
                ->get("{$baseUrl}/api/integrations/sparc/attachments/{$cleanAttachmentId}");

            if (! $resp->successful()) {
                abort($resp->status(), 'Gagal memuat lampiran dari HaloAPU.');
            }

            $rawType = strtolower(trim(explode(';', (string) $resp->header('Content-Type'))[0]));
            $contentType = $rawType !== '' ? $rawType : $fallbackMime;
            $disposition = in_array($contentType, $safeInlineMimes, true) ? 'inline' : 'attachment';
            if ($disposition === 'attachment' && in_array($contentType, ['image/svg+xml', 'text/html', 'application/xhtml+xml'], true)) {
                $contentType = 'application/octet-stream';
            }

            return response($resp->body(), 200, [
                'Content-Type' => $contentType,
                'Content-Disposition' => $disposition.'; filename="'.addslashes($fileName).'"',
                'X-Content-Type-Options' => 'nosniff',
                'Cache-Control' => 'private, max-age=86400',
            ]);
        } catch (\Throwable $e) {
            Log::warning('HaloAPU streamAttachment error: '.$e->getMessage());
            abort(502, 'Gagal terhubung ke storage lampiran HaloAPU.');
        }
    }

    /**
     * Resolve and validate the configured HaloAPU base URL against SSRF rules.
     */
    protected function resolveConfiguredBaseUrl(bool $throwWhenMissing = false): ?string
    {
        $conn = HaloApuConnection::current();
        $baseUrl = rtrim((string) ($conn->base_url ?: config('services.haloapu.base_url', '')), '/');

        if ($baseUrl === '') {
            if ($throwWhenMissing) {
                throw new RuntimeException('Base URL HaloAPU belum dikonfigurasi.');
            }

            return null;
        }

        try {
            app(UrlSafetyValidator::class)->assertSafeOrFail($baseUrl);
        } catch (\Throwable $e) {
            if ($throwWhenMissing) {
                throw new RuntimeException($e->getMessage(), 0, $e);
            }

            Log::warning("Blocked unsafe HaloAPU URL: {$e->getMessage()}");

            return null;
        }

        return $baseUrl;
    }

    /**
     * Resolve numerical/clean HaloAPU ticket identifier for REST endpoint paths.
     */
    protected function resolveRemoteTicketId(HaloApuTicket $ticket): string
    {
        return (string) ($ticket->raw_ticket_id ?: str_replace('-', '', $ticket->haloapu_ticket_id));
    }

    /**
     * Synchronize Humas admin accounts from HaloAPU into SPARC users without downgrading existing admins or wiping passwords.
     *
     * @return array{total: int, created: int, updated: int, skipped: int, preserved_admins: int}
     */
    public function syncHumasAccounts(): array
    {
        $baseUrl = $this->resolveConfiguredBaseUrl(true);
        $start = microtime(true);
        $response = $this->client()->get("{$baseUrl}/api/integrations/sparc/humas-accounts");
        $latency = (int) round((microtime(true) - $start) * 1000);

        if (! $response->successful()) {
            HaloApuSyncLog::create([
                'direction' => 'manual_pull',
                'event_type' => 'humas_accounts.sync',
                'status' => 'failed',
                'latency_ms' => $latency,
                'http_status' => $response->status(),
                'note' => "Gagal tarik akun HUMAS: HTTP {$response->status()}",
            ]);

            throw new RuntimeException("Gagal mengambil daftar akun HUMAS dari HaloAPU (HTTP {$response->status()}).");
        }

        $payload = $response->json('data');
        if (! is_array($payload)) {
            $raw = $response->json();
            $payload = is_array($raw) && array_is_list($raw) ? $raw : [];
        }

        RbacService::ensureSeeded();
        $rolesBySlug = Role::query()
            ->whereIn('slug', ['manager', 'creator'])
            ->get()
            ->keyBy('slug');

        $urlValidator = app(UrlSafetyValidator::class);
        $created = 0;
        $updated = 0;
        $skipped = 0;
        $preservedAdmins = 0;

        DB::transaction(function () use (
            $payload,
            $rolesBySlug,
            $urlValidator,
            &$created,
            &$updated,
            &$skipped,
            &$preservedAdmins
        ): void {
            foreach ($payload as $account) {
                if (! is_array($account)) {
                    $skipped++;

                    continue;
                }

                $email = strtolower(trim((string) ($account['email'] ?? '')));
                $name = trim((string) ($account['name'] ?? ($account['username'] ?? '')));
                if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false || $name === '') {
                    $skipped++;

                    continue;
                }

                $rawRole = strtolower(trim((string) ($account['role'] ?? '')));
                $isManagerRole = in_array($rawRole, [
                    'manager', 'kepala_humas', 'kepala humas', 'koordinator', 'supervisor', 'lead', 'head', 'kasubag', 'kabag',
                ], true)
                    || str_contains($rawRole, 'kepala')
                    || str_contains($rawRole, 'koordinator')
                    || str_contains($rawRole, 'manager');
                $targetSlug = $isManagerRole ? 'manager' : 'creator';
                /** @var Role|null $targetRole */
                $targetRole = $rolesBySlug->get($targetSlug) ?? $rolesBySlug->get('creator');

                $rawNoWa = trim((string) ($account['no_wa'] ?? ''));
                $rawUsername = trim((string) ($account['username'] ?? ''));
                $usernameSeed = $rawUsername !== '' ? $rawUsername : $email;
                $rawAvatar = trim((string) ($account['avatar_url'] ?? ''));
                $safeAvatar = ($rawAvatar !== '' && $urlValidator->validateExternalUrl($rawAvatar)['safe'])
                    ? $rawAvatar
                    : null;

                /** @var User|null $existing */
                $existing = User::query()->whereRaw('LOWER(email) = ?', [$email])->first();

                if ($existing) {
                    $isProtectedAdmin = $existing->isSuperAdmin()
                        || $existing->hasRole('admin')
                        || strtolower((string) ($existing->primary_role ?: $existing->role)) === 'admin';

                    $updateData = [
                        'name' => $name,
                    ];
                    if (! $isProtectedAdmin) {
                        if ($rawUsername !== '') {
                            $updateData['username'] = User::generateUniqueUsername($rawUsername, (int) $existing->id);
                        } elseif (trim((string) ($existing->username ?? '')) === '') {
                            $updateData['username'] = User::generateUniqueUsername($email, (int) $existing->id);
                        }
                    } elseif (trim((string) ($existing->username ?? '')) === '') {
                        $updateData['username'] = User::generateUniqueUsername($usernameSeed, (int) $existing->id);
                    }
                    if ($rawNoWa !== '') {
                        $updateData['no_wa'] = Str::limit($rawNoWa, 30, '');
                    }
                    if ($safeAvatar !== null) {
                        $updateData['avatar'] = $safeAvatar;
                    }
                    if (! $isProtectedAdmin && array_key_exists('is_active', $account)) {
                        $updateData['is_active'] = (bool) $account['is_active'];
                    }

                    $existing->forceFill($updateData)->save();

                    if ($isProtectedAdmin) {
                        $preservedAdmins++;
                    } elseif ($targetRole) {
                        $existing->syncRbacRoles([(int) $targetRole->id], $targetSlug);
                    }

                    $updated++;

                    continue;
                }

                /** @var User $newUser */
                $newUser = User::query()->create([
                    'name' => $name,
                    'username' => User::generateUniqueUsername($usernameSeed),
                    'email' => $email,
                    'no_wa' => $rawNoWa !== '' ? Str::limit($rawNoWa, 30, '') : null,
                    'password' => Hash::make(Str::random(40)),
                    'role' => $targetSlug,
                    'primary_role' => $targetSlug,
                    'avatar' => $safeAvatar,
                    'capacity_hours' => 32,
                    'is_active' => array_key_exists('is_active', $account) ? (bool) $account['is_active'] : true,
                    'notify_browser' => true,
                    'notify_inapp' => true,
                    'notify_sound' => true,
                ]);

                if ($targetRole) {
                    $newUser->syncRbacRoles([(int) $targetRole->id], $targetSlug);
                }

                $created++;
            }
        });

        HaloApuSyncLog::create([
            'direction' => 'manual_pull',
            'event_type' => 'humas_accounts.sync',
            'status' => 'success',
            'fetched_count' => count($payload),
            'latency_ms' => $latency,
            'http_status' => $response->status(),
            'note' => sprintf(
                'Sinkronisasi akun HUMAS selesai: %d dibuat, %d diperbarui, %d admin dipertahankan.',
                $created,
                $updated,
                $preservedAdmins
            ),
        ]);

        return [
            'total' => count($payload),
            'created' => $created,
            'updated' => $updated,
            'skipped' => $skipped,
            'preserved_admins' => $preservedAdmins,
        ];
    }

    /**
     * Send best-effort publish link reminder to HaloAPU HUMAS admins for a ready/published ticket without IG URL.
     */
    public function sendPublishLinkReminder(
        HaloApuTicket $hat,
        ?ContentItem $item = null,
        ?string $customMessage = null
    ): bool {
        $conn = HaloApuConnection::current();
        if (! $conn->is_enabled) {
            return false;
        }

        $baseUrl = $this->resolveConfiguredBaseUrl();
        if ($baseUrl === null) {
            return false;
        }

        $id = $this->resolveRemoteTicketId($hat);
        $title = Str::limit((string) ($item?->title ?: $hat->title), 255, '');
        $contentCode = $item?->content_id ? Str::limit((string) $item->content_id, 100, '') : null;
        $defaultMessage = sprintf(
            'Konten "%s"%s (Tiket #%s) sudah disetujui/tayang, namun tautan publikasi Instagram belum dilengkapi di SPARC. Mohon segera menambahkan Link Upload IG.',
            $title,
            $contentCode ? " [{$contentCode}]" : '',
            $hat->haloapu_ticket_id
        );
        $appBaseUrl = rtrim((string) config('app.url'), '/');
        $sparcUrl = ($appBaseUrl !== '' && preg_match('/^https?:\/\//i', $appBaseUrl) === 1)
            ? Str::limit("{$appBaseUrl}/content", 500, '')
            : null;

        $payload = array_filter([
            'message' => Str::limit((string) ($customMessage ?: $defaultMessage), 1000, ''),
            'content_id' => $contentCode,
            'title' => $title,
            'sparc_url' => $sparcUrl,
        ], static fn (mixed $v): bool => $v !== null && $v !== '');

        $start = microtime(true);
        try {
            $response = $this->client()->post("{$baseUrl}/api/integrations/sparc/tickets/{$id}/publish-reminder", $payload);
            $latency = (int) round((microtime(true) - $start) * 1000);

            HaloApuSyncLog::create([
                'direction' => 'outbound_push',
                'event_type' => 'ticket.publish_reminder',
                'status' => $response->successful() ? 'success' : 'failed',
                'fetched_count' => $response->successful() ? 1 : 0,
                'latency_ms' => $latency,
                'http_status' => $response->status(),
                'note' => $response->successful()
                    ? "Pengingat tautan publikasi dikirim ke HaloAPU untuk tiket #{$hat->haloapu_ticket_id}."
                    : "Gagal kirim pengingat tautan: HTTP {$response->status()}",
            ]);

            return $response->successful();
        } catch (\Throwable $e) {
            Log::warning("HaloAPU sendPublishLinkReminder error for #{$hat->haloapu_ticket_id}: {$e->getMessage()}");

            return false;
        }
    }

    /**
     * Sync final deliverable IG URL back to HaloAPU even when the ticket is already in 'solve' status.
     */
    public function pushDeliverableLink(HaloApuTicket $hat, string $publishedUrl, ?string $note = null): bool
    {
        $conn = HaloApuConnection::current();
        if (! $conn->is_enabled) {
            return false;
        }

        $cleanUrl = trim($publishedUrl);
        if ($cleanUrl === '') {
            return false;
        }

        $baseUrl = $this->resolveConfiguredBaseUrl();
        if ($baseUrl === null) {
            return false;
        }

        $id = $this->resolveRemoteTicketId($hat);
        $actorEmail = auth()->user()?->email;
        $payload = [
            'deliverable_url' => Str::limit($cleanUrl, 500, ''),
            'catatan' => Str::limit((string) ($note ?: "Tautan publikasi resmi Instagram ditambahkan dari SPARC: {$cleanUrl}"), 1000, ''),
            'actor_name' => Str::limit((string) (auth()->user()?->name ?? 'SPARC System'), 100, ''),
            'actor_email' => ($actorEmail && filter_var($actorEmail, FILTER_VALIDATE_EMAIL)) ? Str::limit((string) $actorEmail, 100, '') : null,
        ];

        $start = microtime(true);
        try {
            $response = $this->client()->post("{$baseUrl}/api/integrations/sparc/tickets/{$id}/deliverable", $payload);
            $latency = (int) round((microtime(true) - $start) * 1000);

            if ($response->successful()) {
                $hat->update([
                    'deliverable_url' => $cleanUrl,
                    'last_synced_at' => now(),
                    'sync_status' => 'converted',
                ]);

                HaloApuSyncLog::create([
                    'direction' => 'outbound_push',
                    'event_type' => 'ticket.deliverable_push',
                    'status' => 'success',
                    'fetched_count' => 1,
                    'latency_ms' => $latency,
                    'http_status' => $response->status(),
                    'note' => "Tautan hasil akhir tiket #{$hat->haloapu_ticket_id} disinkronkan ke HaloAPU.",
                ]);

                return true;
            }

            HaloApuSyncLog::create([
                'direction' => 'outbound_push',
                'event_type' => 'ticket.deliverable_push',
                'status' => 'failed',
                'latency_ms' => $latency,
                'http_status' => $response->status(),
                'note' => "Gagal sinkronkan tautan deliverable: HTTP {$response->status()}",
            ]);

            return false;
        } catch (\Throwable $e) {
            Log::warning("HaloAPU pushDeliverableLink error for #{$hat->haloapu_ticket_id}: {$e->getMessage()}");

            return false;
        }
    }

    /**
     * Find an existing Instagram Auto-Sync ContentItem matching a published URL or IG shortcode.
     */
    public function findMatchingAutoSyncContentItem(string $publishedUrl, ?string $mediaId = null, ?int $excludeId = null): ?ContentItem
    {
        $cleanUrl = strtolower(trim($publishedUrl));
        $shortcode = $cleanUrl !== '' ? app(InstagramGraphService::class)->extractShortcode($publishedUrl) : null;

        $query = ContentItem::query()->where('pic_name', 'Instagram Auto-Sync');
        if ($excludeId !== null) {
            $query->where('id', '!=', $excludeId);
        }

        $query->where(function ($q) use ($cleanUrl, $shortcode, $mediaId): void {
            if (! empty($mediaId)) {
                $q->where('ig_media_id', $mediaId);
            }
            if ($cleanUrl !== '') {
                $method = ! empty($mediaId) ? 'orWhere' : 'where';
                $q->{$method}('published_url', $cleanUrl);
            }
            if ($shortcode !== null) {
                $q->orWhere('published_url', 'like', '%'.$shortcode.'%');
            }
        });

        $igService = app(InstagramGraphService::class);
        foreach ($query->orderByDesc('reach')->orderBy('id')->get() as $cand) {
            if (! empty($mediaId) && $cand->ig_media_id === $mediaId) {
                return $cand;
            }
            $candUrl = strtolower(trim((string) $cand->published_url));
            if ($candUrl !== '' && $candUrl === $cleanUrl) {
                return $cand;
            }
            if ($shortcode !== null && $igService->extractShortcode((string) $cand->published_url) === $shortcode) {
                return $cand;
            }
        }

        return null;
    }

    /**
     * Merge & soft-delete duplicate Instagram Auto-Sync ContentItems into the target ContentItem, preserving unique ig_media_id.
     */
    public function deduplicateAutoSyncDuplicates(ContentItem $item, string $publishedUrl, ?string $mediaId = null): int
    {
        $cleanUrl = strtolower(trim($publishedUrl));
        $igService = app(InstagramGraphService::class);
        $shortcode = $cleanUrl !== '' ? $igService->extractShortcode($publishedUrl) : null;

        return DB::transaction(function () use ($item, $cleanUrl, $shortcode, $mediaId, $igService): int {
            $candidates = ContentItem::withTrashed()
                ->where('id', '!=', $item->id)
                ->where(function ($q) use ($cleanUrl, $shortcode, $mediaId): void {
                    if (! empty($mediaId)) {
                        $q->where('ig_media_id', $mediaId);
                    }
                    $q->orWhere(function ($autoQ) use ($cleanUrl, $shortcode): void {
                        $autoQ->where('pic_name', 'Instagram Auto-Sync')
                            ->where(function ($matchQ) use ($cleanUrl, $shortcode): void {
                                if ($cleanUrl !== '') {
                                    $matchQ->whereRaw('LOWER(published_url) = ?', [$cleanUrl]);
                                }
                                if ($shortcode !== null) {
                                    $matchQ->orWhere('published_url', 'like', '%'.$shortcode.'%');
                                }
                            });
                    });
                })
                ->orderBy('id')
                ->get();

            $mergedCount = 0;

            foreach ($candidates as $cand) {
                $matchesMedia = ! empty($mediaId) && $cand->ig_media_id === $mediaId;
                $candUrl = strtolower(trim((string) $cand->published_url));
                $matchesUrl = $cleanUrl !== '' && $candUrl === $cleanUrl;
                $matchesShortcode = $shortcode !== null && $igService->extractShortcode((string) $cand->published_url) === $shortcode;

                if (! $matchesMedia && ! $matchesUrl && ! $matchesShortcode) {
                    continue;
                }

                if ($cand->pic_name !== 'Instagram Auto-Sync') {
                    // Never delete another real planned ContentItem; only free conflicting soft-deleted ig_media_id
                    if ($cand->trashed() && $matchesMedia) {
                        ContentItem::withTrashed()->where('id', $cand->id)->update(['ig_media_id' => null]);
                    }

                    continue;
                }

                if (Schema::hasTable('instagram_comments')) {
                    DB::table('instagram_comments')->where('content_item_id', $cand->id)->update(['content_item_id' => $item->id]);
                }
                if (Schema::hasTable('instagram_schedules')) {
                    DB::table('instagram_schedules')->where('content_item_id', $cand->id)->update(['content_item_id' => $item->id]);
                }
                if (Schema::hasTable('haloapu_tickets') && ! HaloApuTicket::where('content_item_id', $item->id)->exists()) {
                    DB::table('haloapu_tickets')->where('content_item_id', $cand->id)->update(['content_item_id' => $item->id]);
                }

                $mergePayload = [];
                if (empty($item->ig_media_id) && ! empty($cand->ig_media_id)) {
                    $mergePayload['ig_media_id'] = $cand->ig_media_id;
                }
                if (empty($item->ig_media_url) && ! empty($cand->ig_media_url)) {
                    $mergePayload['ig_media_url'] = $cand->ig_media_url;
                }
                if (empty($item->ig_thumbnail_url) && ! empty($cand->ig_thumbnail_url)) {
                    $mergePayload['ig_thumbnail_url'] = $cand->ig_thumbnail_url;
                }
                if (empty($item->caption) && ! empty($cand->caption)) {
                    $mergePayload['caption'] = $cand->caption;
                }
                if (empty($item->metrics_synced_at) && ! empty($cand->metrics_synced_at)) {
                    $mergePayload['metrics_synced_at'] = $cand->metrics_synced_at;
                }

                foreach (['reach', 'views', 'likes', 'comments_count', 'shares', 'saves', 'reels_watch_time'] as $metricKey) {
                    $candVal = $cand->{$metricKey};
                    $currVal = $item->{$metricKey};
                    if ($candVal !== null && ($currVal === null || (int) $candVal > (int) $currVal)) {
                        $mergePayload[$metricKey] = (int) $candVal;
                    }
                }
                if ($cand->reels_avg_watch_time !== null && ($item->reels_avg_watch_time === null || (float) $cand->reels_avg_watch_time > (float) $item->reels_avg_watch_time)) {
                    $mergePayload['reels_avg_watch_time'] = (float) $cand->reels_avg_watch_time;
                }

                // Clear colliding unique ig_media_id BEFORE soft-deleting & updating $item
                if (! empty($cand->ig_media_id)) {
                    ContentItem::withTrashed()->where('id', $cand->id)->update(['ig_media_id' => null]);
                }

                if (! $cand->trashed()) {
                    $cand->delete();
                }

                if (! empty($mergePayload)) {
                    $item->update($mergePayload);
                    $item->refresh();
                }

                $mergedCount++;
            }

            return $mergedCount;
        });
    }

    /**
     * Link a published URL onto a ContentItem, pull IG metrics when configured, and merge/soft-delete Auto-Sync duplicates.
     *
     * @return array{deduplicated: int, metrics_synced: bool}
     */
    public function linkPublishedUrlAndDeduplicate(ContentItem $item, string $publishedUrl): array
    {
        $cleanUrl = trim($publishedUrl);
        if ($cleanUrl === '') {
            return ['deduplicated' => 0, 'metrics_synced' => false];
        }

        if (trim((string) ($item->published_url ?? '')) !== $cleanUrl) {
            $item->update(['published_url' => $cleanUrl]);
        }

        $fetched = null;
        $igService = app(InstagramGraphService::class);
        if ($igService->isConfigured()) {
            try {
                $res = $igService->fetchMediaMetrics($cleanUrl);
                if ($res['success'] ?? false) {
                    $fetched = $res;
                }
            } catch (\Throwable $e) {
                Log::warning("Non-fatal IG metrics fetch during publish link for {$item->content_id}: {$e->getMessage()}");
            }
        }

        $resolvedMediaId = is_array($fetched) ? trim((string) ($fetched['media_id'] ?? '')) : '';
        $targetMediaId = $resolvedMediaId !== '' ? $resolvedMediaId : ($item->ig_media_id ?: null);

        $dedupCount = DB::transaction(function () use ($item, $cleanUrl, $targetMediaId, $fetched): int {
            $count = $this->deduplicateAutoSyncDuplicates($item, $cleanUrl, $targetMediaId);

            if (is_array($fetched)) {
                $item->update([
                    'ig_media_id' => $fetched['media_id'] ?? $item->ig_media_id,
                    'ig_media_url' => $fetched['media_url'] ?? $item->ig_media_url,
                    'ig_thumbnail_url' => $fetched['thumbnail_url'] ?? $item->ig_thumbnail_url,
                    'reach' => $fetched['reach'] ?? $item->reach,
                    'views' => $fetched['views'] ?? $item->views,
                    'likes' => $fetched['likes'] ?? $item->likes,
                    'comments_count' => $fetched['comments_count'] ?? $item->comments_count,
                    'shares' => $fetched['shares'] ?? $item->shares,
                    'saves' => $fetched['saves'] ?? $item->saves,
                    'reels_watch_time' => $fetched['reels_watch_time'] ?? $item->reels_watch_time,
                    'reels_avg_watch_time' => $fetched['reels_avg_watch_time'] ?? $item->reels_avg_watch_time,
                    'metrics_synced_at' => now(),
                ]);
            }

            return $count;
        });

        $item->refresh();

        return [
            'deduplicated' => $dedupCount,
            'metrics_synced' => is_array($fetched),
        ];
    }

    /**
     * Resolve, create, or claim a ContentItem as 'published' when delivering a HaloAPU ticket without prior Planner conversion.
     */
    public function deliverTicketToContentItem(HaloApuTicket $hat, string $deliverableUrl, ?string $actorName = null): ContentItem
    {
        $cleanUrl = trim($deliverableUrl);
        $actor = $actorName ?: (auth()->user()?->name ?? 'Tim HUMAS');

        return DB::transaction(function () use ($hat, $cleanUrl, $actor): ContentItem {
            $item = null;

            if ($hat->content_item_id) {
                $item = ContentItem::withTrashed()->find($hat->content_item_id);
                if ($item && $item->trashed()) {
                    $item->restore();
                }
            }

            if (! $item) {
                $item = ContentItem::query()->where('ticket_id', $hat->haloapu_ticket_id)->first();
            }

            if ($item) {
                $oldStatus = $item->status;
                $item->update([
                    'status' => 'published',
                    'published_url' => $cleanUrl,
                    'pic_name' => in_array($item->pic_name, ['', 'Belum Ditugaskan'], true)
                        ? ($hat->assigned_operator_name ?: $actor)
                        : $item->pic_name,
                ]);
                if ($oldStatus !== 'published') {
                    $item->history()->create([
                        'from_status' => $oldStatus,
                        'to_status' => 'published',
                        'actor' => $actor,
                        'note' => "Hasil diserahkan untuk tiket HaloAPU #{$hat->haloapu_ticket_id} ({$cleanUrl}).",
                    ]);
                }
            } else {
                $autoSyncMatch = $this->findMatchingAutoSyncContentItem($cleanUrl);
                if ($autoSyncMatch) {
                    $oldStatus = $autoSyncMatch->status;
                    $autoSyncMatch->update([
                        'ticket_id' => $hat->haloapu_ticket_id,
                        'title' => $hat->title ?: $autoSyncMatch->title,
                        'brief' => $autoSyncMatch->brief ?: $hat->brief,
                        'status' => 'published',
                        'published_url' => $cleanUrl,
                        'pic_name' => $hat->assigned_operator_name ?: $actor,
                    ]);
                    $autoSyncMatch->history()->create([
                        'from_status' => $oldStatus,
                        'to_status' => 'published',
                        'actor' => $actor,
                        'note' => "Postingan Instagram Auto-Sync ditautkan langsung ke tiket HaloAPU #{$hat->haloapu_ticket_id}.",
                    ]);
                    $item = $autoSyncMatch;
                } else {
                    /** @var ContentItem $created */
                    $created = ContentItem::create($this->buildContentAttributesFromTicket(
                        $hat,
                        'published',
                        $cleanUrl,
                        $actor
                    ));
                    $created->history()->create([
                        'from_status' => null,
                        'to_status' => 'published',
                        'actor' => $actor,
                        'note' => "Konten langsung dipublikasikan & diserahkan untuk tiket HaloAPU #{$hat->haloapu_ticket_id}.",
                    ]);
                    $item = $created;
                }
            }

            $this->linkPublishedUrlAndDeduplicate($item, $cleanUrl);

            $hat->update([
                'content_item_id' => $item->id,
                'deliverable_url' => $cleanUrl,
                'haloapu_status' => 'solve',
                'sync_status' => 'converted',
            ]);

            return $item->fresh();
        });
    }

    /**
     * Handle transition to 'ready_to_publish': auto-solve linked HaloAPU ticket and send IG-link reminder when published_url is empty.
     */
    public function handleReadyToPublishContent(ContentItem $item): void
    {
        $conn = HaloApuConnection::current();
        if (! $conn->is_enabled || ! $conn->auto_solve_on_publish) {
            return;
        }

        /** @var HaloApuTicket|null $hat */
        $hat = $item->haloApuTicket ?? (! empty($item->ticket_id)
            ? HaloApuTicket::where('haloapu_ticket_id', $item->ticket_id)->first()
            : null);

        if (! $hat || in_array($hat->haloapu_status, ['solve', 'reject', 'dibatalkan'], true)) {
            return;
        }

        $designOrPublishedUrl = trim((string) ($item->published_url ?: ($item->result_design_url ?: '')));
        $note = 'Konten telah disetujui ke tahap Siap Tayang oleh Tim HUMAS.';
        if ($designOrPublishedUrl !== '') {
            $note .= " Tautan hasil: {$designOrPublishedUrl}";
        }

        $this->pushTicketStatus($hat, 'solve', $note, $designOrPublishedUrl !== '' ? $designOrPublishedUrl : null);
        $hat->update([
            'deliverable_url' => $designOrPublishedUrl !== '' ? $designOrPublishedUrl : $hat->deliverable_url,
            'sync_status' => 'converted',
        ]);

        if (trim((string) ($item->published_url ?? '')) === '') {
            $this->sendPublishLinkReminder($hat, $item);
        }
    }

    /**
     * Centrally handle publishing of a ContentItem linked to HaloAPU.
     * Auto-solves pending tickets on publish, or pushes updated final deliverable links to already-solved tickets.
     */
    public function handlePublishedContent(ContentItem $item, ?string $publishedUrl = null): void
    {
        $conn = HaloApuConnection::current();
        if (! $conn->is_enabled) {
            return;
        }

        /** @var HaloApuTicket|null $hat */
        $hat = $item->haloApuTicket ?? (! empty($item->ticket_id)
            ? HaloApuTicket::where('haloapu_ticket_id', $item->ticket_id)->first()
            : null);

        if (! $hat || in_array($hat->haloapu_status, ['reject', 'dibatalkan'], true)) {
            return;
        }

        $url = trim((string) ($publishedUrl ?? $item->published_url ?? ''));

        if ($hat->haloapu_status === 'solve') {
            if ($url !== '' && $url !== trim((string) ($hat->deliverable_url ?? ''))) {
                $this->pushDeliverableLink($hat, $url);
            } elseif ($url === '' && trim((string) ($hat->deliverable_url ?? '')) === '') {
                $this->sendPublishLinkReminder($hat, $item);
            }

            return;
        }

        if (! $conn->auto_solve_on_publish) {
            return;
        }

        $note = 'Konten telah selesai diproduksi dan resmi dipublikasikan oleh Tim HUMAS.';
        if ($url !== '') {
            $note .= " Tautan tayang: {$url}";
        }

        $this->pushTicketStatus($hat, 'solve', $note, $url !== '' ? $url : null);
        $hat->update([
            'deliverable_url' => $url !== '' ? $url : $hat->deliverable_url,
            'sync_status' => 'converted',
        ]);

        if ($url === '') {
            $this->sendPublishLinkReminder($hat, $item);
        }
    }
}
