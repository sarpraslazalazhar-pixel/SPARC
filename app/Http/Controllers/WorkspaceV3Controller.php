<?php

namespace App\Http\Controllers;

use App\Http\Requests\Integration\UpdateHaloApuSettingsRequest;
use App\Http\Resources\ContentItemResource;
use App\Models\AiSetting;
use App\Models\ContentItem;
use App\Models\ContentPillar;
use App\Models\ContentTask;
use App\Models\HaloApuConnection;
use App\Models\HaloApuSyncLog;
use App\Models\HaloApuTicket;
use App\Models\InstagramConnection;
use App\Models\InstagramSchedule;
use App\Models\Role;
use App\Models\User;
use App\Models\YouTubeConnection;
use App\Models\YouTubeSchedule;
use App\Rules\SafeExternalUrl;
use App\Services\AccountThemeService;
use App\Services\HaloApuClientService;
use App\Services\InstagramGraphService;
use App\Services\RbacService;
use App\Services\SparcExcelReportService;
use App\Services\YouTubeApiService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class WorkspaceV3Controller extends Controller
{
    /**
     * Operational reference date for consistent deadline & schedule evaluation.
     */
    public const TODAY = '2026-10-27';

    private static function hasTableCached(Request $request, string $table): bool
    {
        $key = '_sparc_tbl_'.$table;
        if ($request->attributes->has($key)) {
            return (bool) $request->attributes->get($key);
        }
        $exists = Schema::hasTable($table);
        $request->attributes->set($key, $exists);

        return $exists;
    }

    /**
     * Ensure the SPARC v3 operational workspace state is initialized in session.
     *
     * @return array<string, mixed>
     */
    public static function resolveAuthContextData(Request $request): array
    {
        if ($request->hasSession()) {
            self::syncGlobalNotificationsIntoSession($request);
        }

        if ($request->isMethodSafe() && $request->attributes->has('_sparc_auth_context')) {
            /** @var array<string, mixed> $cachedAuth */
            $cachedAuth = $request->attributes->get('_sparc_auth_context');

            return $cachedAuth;
        }

        if (! $request->hasSession()) {
            $seed = self::defaultSeed();

            return [
                'currentUser' => null,
                'activeRole' => 'viewer',
                'isSuperAdmin' => false,
                'permissions' => [],
                'can' => RbacService::canFlagsForUser(null),
                'personas' => array_values(self::rolePersonas()),
                'session' => null,
                'seedNotifications' => $seed['notifications'] ?? [],
            ];
        }

        $session = $request->session();

        if (! $session->has('sparc_v3.initialized') || $session->get('sparc_v3.seed_version') !== 2) {
            $seed = self::defaultSeed();
            foreach ($seed as $key => $value) {
                $session->put("sparc_v3.{$key}", $value);
            }
            $session->put('sparc_v3.initialized', true);
            $session->put('sparc_v3.seed_version', 2);
        }

        $personas = self::rolePersonas();
        $authUser = $request->user();

        if (! $authUser instanceof User) {
            return [
                'currentUser' => null,
                'activeRole' => 'viewer',
                'isSuperAdmin' => false,
                'permissions' => [],
                'can' => RbacService::canFlagsForUser(null),
                'personas' => array_values($personas),
            ];
        }

        RbacService::ensureSeeded();

        $resolvedRoles = RbacService::resolveUserRoles($authUser);
        $primaryRole = RbacService::primaryRoleForUser($authUser);
        $isSuperAdmin = RbacService::userIsSuperAdmin($authUser);
        $permissions = RbacService::userPermissionKeys($authUser);
        $can = RbacService::canFlagsForUser($authUser);

        $activeRole = $primaryRole['slug'] ?? 'viewer';
        $roleLabel = $primaryRole['name'] ?? ($isSuperAdmin ? 'Administrator' : 'Tanpa Peran');

        $currentUser = [
            'id' => (string) $authUser->id,
            'name' => $authUser->name,
            'username' => (string) ($authUser->username ?? ''),
            'email' => $authUser->email,
            'no_wa' => $authUser->no_wa ?? '',
            'role' => $activeRole,
            'roleLabel' => $roleLabel,
            'roles' => array_map(static fn (array $role): array => [
                'id' => $role['id'],
                'slug' => $role['slug'],
                'name' => $role['name'],
                'isSystem' => $role['isSystem'],
                'isSuperAdmin' => $role['isSuperAdmin'],
                'level' => $role['level'],
            ], $resolvedRoles),
            'isSuperAdmin' => $isSuperAdmin,
            'avatar' => $authUser->avatar ?: 'https://ui-avatars.com/api/?name='.urlencode($authUser->name).'&background=1546D8&color=fff&size=128&bold=true',
            'hasCustomAvatar' => ! empty($authUser->avatar),
            'notify_browser' => (bool) ($authUser->notify_browser ?? true),
            'notify_inapp' => (bool) ($authUser->notify_inapp ?? true),
            'notify_sound' => (bool) ($authUser->notify_sound ?? true),
            'createdAt' => $authUser->created_at?->format('d M Y') ?? '',
        ];

        $result = [
            'currentUser' => $currentUser,
            'activeRole' => $activeRole,
            'isSuperAdmin' => $isSuperAdmin,
            'permissions' => $permissions,
            'can' => $can,
            'personas' => array_values($personas),
        ];

        if ($request->isMethodSafe()) {
            $request->attributes->set('_sparc_auth_context', $result);
        }

        return $result;
    }

    /**
     * Lightweight Instagram connection summary for shared Inertia props (avoids loading sync_logs/ads_data/content_items).
     *
     * @return array<string, mixed>
     */
    public static function resolveLightweightInstagramStatus(Request $request): array
    {
        if ($request->isMethodSafe() && $request->attributes->has('_sparc_light_ig_status')) {
            /** @var array<string, mixed> $cachedIg */
            $cachedIg = $request->attributes->get('_sparc_light_ig_status');

            return $cachedIg;
        }

        $sessionIg = $request->hasSession() ? $request->session()->get('sparc_v3.settings.instagram', []) : [];
        $conn = null;
        if (self::hasTableCached($request, 'instagram_connections')) {
            try {
                $conn = InstagramConnection::current();
            } catch (\Throwable) {
                $conn = null;
            }
        }

        $connected = ! empty($conn?->connected) || ! empty($sessionIg['connected']);
        $grantedScopes = is_array($conn?->granted_scopes) && ! empty($conn->granted_scopes)
            ? array_values($conn->granted_scopes)
            : [];
        $requestedScopes = is_array($conn?->requested_scopes) && ! empty($conn->requested_scopes)
            ? array_values($conn->requested_scopes)
            : [];
        if (empty($requestedScopes) && $connected && empty($grantedScopes)) {
            $requestedScopes = (new InstagramGraphService)->resolveRequestedScopes();
        }
        $effectiveScopes = ! empty($grantedScopes) ? $grantedScopes : ($connected ? $requestedScopes : []);
        $accountInsights = is_array($conn?->account_insights) ? $conn->account_insights : [];
        $bestPostingHours = is_array($accountInsights['best_posting_hours'] ?? null) && ! empty($accountInsights['best_posting_hours'])
            ? $accountInsights['best_posting_hours']
            : ['11:30 WIB', '16:30 WIB', '19:30 WIB'];

        $status = [
            'connected' => $connected,
            'username' => (string) ($conn?->username ?: ($sessionIg['username'] ?? '')),
            'name' => (string) ($conn?->name ?: ($sessionIg['name'] ?? '')),
            'biography' => (string) ($conn?->biography ?? ''),
            'website' => (string) ($conn?->website ?? ''),
            'profilePictureUrl' => $conn?->profile_picture_url,
            'followersCount' => $conn?->followers_count,
            'mediaCount' => $conn?->media_count,
            'lastSyncedAt' => $conn?->last_synced_at?->format('d M Y, H:i').' WIB',
            'capabilities' => InstagramGraphService::mapCapabilitiesFromScopes($effectiveScopes),
            'bestPostingHours' => $bestPostingHours,
            'accountInsights' => $accountInsights,
        ];

        if ($request->isMethodSafe()) {
            $request->attributes->set('_sparc_light_ig_status', $status);
        }

        return $status;
    }

    /**
     * Lightweight sidebar badge counts using aggregate SQL COUNT(*) queries instead of hydrating thousands of models.
     *
     * @return array{incoming: int, readyToPublish: int, reviewApproval: int, unrepliedComments: int}
     */
    public static function resolveLightweightNavigationBadges(Request $request): array
    {
        if ($request->isMethodSafe() && $request->attributes->has('_sparc_light_badges')) {
            /** @var array{incoming: int, readyToPublish: int, reviewApproval: int, unrepliedComments: int} $cachedBadges */
            $cachedBadges = $request->attributes->get('_sparc_light_badges');

            return $cachedBadges;
        }

        $reviewQueue = 0;
        $readyQueue = 0;
        if (self::hasTableCached($request, 'content_items')) {
            try {
                $counts = ContentItem::query()
                    ->whereIn('status', ['review_approval', 'ready_to_publish'])
                    ->selectRaw("
                        SUM(CASE WHEN status = 'review_approval' THEN 1 ELSE 0 END) as review_cnt,
                        SUM(CASE WHEN status = 'ready_to_publish' THEN 1 ELSE 0 END) as ready_cnt
                    ")
                    ->toBase()
                    ->first();
                $reviewQueue = (int) ($counts->review_cnt ?? 0);
                $readyQueue = (int) ($counts->ready_cnt ?? 0);
            } catch (\Throwable) {
                $reviewQueue = 0;
                $readyQueue = 0;
            }
        }

        if ($request->hasSession()) {
            /** @var array<int, array<string, mixed>> $sessionItems */
            $sessionItems = (array) $request->session()->get('sparc_v3.content_items', []);
            foreach ($sessionItems as $sItem) {
                if (($sItem['status'] ?? '') === 'review_approval') {
                    $reviewQueue++;
                }
            }
            /** @var array<int, array<string, mixed>> $sessionPubs */
            $sessionPubs = (array) $request->session()->get('sparc_v3.publications', []);
            foreach ($sessionPubs as $sPub) {
                if (empty($sPub['publishedActualAt'])) {
                    $readyQueue++;
                }
            }
        }

        $pendingIncoming = 0;
        if (self::hasTableCached($request, 'haloapu_tickets')) {
            try {
                /** @var array<string, string> $overrides */
                $overrides = $request->hasSession() ? (array) $request->session()->get('sparc.ticket_overrides', []) : [];
                if (empty($overrides)) {
                    $pendingIncoming = HaloApuTicket::query()->where('sync_status', 'pending')->count();
                } else {
                    $tickets = HaloApuTicket::query()->select(['id', 'haloapu_ticket_id', 'sync_status'])->limit(50)->get();
                    foreach ($tickets as $t) {
                        $effective = $overrides[(string) $t->id] ?? ($overrides[(string) $t->haloapu_ticket_id] ?? $t->sync_status);
                        if ($effective === 'pending') {
                            $pendingIncoming++;
                        }
                    }
                }
            } catch (\Throwable) {
                $pendingIncoming = 0;
            }
        }

        $badges = [
            'incoming' => $pendingIncoming,
            'readyToPublish' => $readyQueue,
            'reviewApproval' => $reviewQueue,
            'unrepliedComments' => 0,
        ];

        if ($request->isMethodSafe()) {
            $request->attributes->set('_sparc_light_badges', $badges);
        }

        return $badges;
    }

    /**
     * Load all pulled Instagram posts as ultra-lightweight plain arrays without hydrating relations (prevents 256MB OOM).
     *
     * @return array<int, array<string, mixed>>
     */
    public static function deduplicateInstagramContentItems(): array
    {
        if (! Schema::hasTable('content_items')) {
            return ['duplicate_groups' => 0, 'removed_rows' => 0, 'unique_ig_posts' => 0, 'manual_non_ig_posts' => 0, 'total_posts' => 0];
        }

        $dupMediaIds = ContentItem::withTrashed()
            ->whereNotNull('ig_media_id')
            ->where('ig_media_id', '!=', '')
            ->select('ig_media_id')
            ->groupBy('ig_media_id')
            ->havingRaw('COUNT(*) > 1')
            ->pluck('ig_media_id')
            ->all();

        $removedRows = 0;
        foreach ($dupMediaIds as $mediaId) {
            $candidates = ContentItem::withTrashed()
                ->where('ig_media_id', $mediaId)
                ->orderByRaw('CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END ASC')
                ->orderByRaw('CASE WHEN ticket_id IS NOT NULL THEN 0 ELSE 1 END ASC')
                ->orderByDesc('reach')
                ->orderBy('id')
                ->get();

            $winner = $candidates->first();
            if (! $winner) {
                continue;
            }

            $loserIds = $candidates->slice(1)->pluck('id')->all();
            if (empty($loserIds)) {
                continue;
            }

            DB::transaction(function () use ($winner, $loserIds, &$removedRows): void {
                if (Schema::hasTable('instagram_comments')) {
                    DB::table('instagram_comments')->whereIn('content_item_id', $loserIds)->update(['content_item_id' => $winner->id]);
                }
                if (Schema::hasTable('instagram_schedules')) {
                    DB::table('instagram_schedules')->whereIn('content_item_id', $loserIds)->update(['content_item_id' => $winner->id]);
                }
                if (Schema::hasTable('haloapu_tickets')) {
                    DB::table('haloapu_tickets')->whereIn('content_item_id', $loserIds)->update(['content_item_id' => $winner->id]);
                }
                if (Schema::hasTable('content_tasks')) {
                    DB::table('content_tasks')->whereIn('content_item_id', $loserIds)->delete();
                }
                if (Schema::hasTable('content_comments')) {
                    DB::table('content_comments')->whereIn('content_item_id', $loserIds)->delete();
                }
                if (Schema::hasTable('content_workflow_histories')) {
                    DB::table('content_workflow_histories')->whereIn('content_item_id', $loserIds)->delete();
                }
                $removedRows += DB::table('content_items')->whereIn('id', $loserIds)->delete();
            });
        }

        $uniqueIg = ContentItem::query()->whereNotNull('ig_media_id')->count();
        $manualNonIg = ContentItem::query()->whereNull('ig_media_id')->count();

        return [
            'duplicate_groups' => count($dupMediaIds),
            'removed_rows' => $removedRows,
            'unique_ig_posts' => $uniqueIg,
            'manual_non_ig_posts' => $manualNonIg,
            'total_posts' => $uniqueIg + $manualNonIg,
        ];
    }

    /**
     * Jumlah konten yang memakai satu pilar; dipakai sebelum penghapusan pilar.
     */
    public static function countContentItemsByPillar(string $pillarKey): int
    {
        return ContentItem::query()->where('pillar', $pillarKey)->count();
    }

    /**
     * Query server-side paginated Instagram library rows + SQL KPI aggregates (scales to 10,000+ posts without lag).
     *
     * @return array<string, mixed>
     */
    public static function queryInstagramLibraryPage(Request $request, int $perPage = 50): array
    {
        $q = trim((string) $request->query('q', ''));
        $month = trim((string) $request->query('month', 'all')) ?: 'all';
        $format = trim((string) $request->query('format', 'all')) ?: 'all';
        $sort = trim((string) $request->query('sort', 'newest')) ?: 'newest';
        if (! in_array($sort, ['newest', 'reach', 'views', 'er'], true)) {
            $sort = 'newest';
        }
        $page = max(1, (int) $request->query('page', 1));

        if (! Schema::hasTable('content_items')) {
            return [
                'contentItems' => [],
                'monthOptions' => [],
                'kpi' => ['totalPosts' => 0, 'measuredCount' => 0, 'totalReach' => null, 'totalViews' => null, 'avgEr' => null],
                'pagination' => ['currentPage' => 1, 'lastPage' => 1, 'perPage' => $perPage, 'total' => 0, 'from' => 0, 'to' => 0],
                'filters' => ['q' => $q, 'month' => $month, 'format' => $format, 'sort' => $sort],
            ];
        }

        $monthOptions = ContentItem::query()
            ->whereNotNull('ig_media_id')
            ->whereNotNull('publish_date')
            ->selectRaw('DISTINCT SUBSTR(publish_date, 1, 7) as ym')
            ->orderByDesc('ym')
            ->toBase()
            ->pluck('ym')
            ->filter(static fn ($ym): bool => is_string($ym) && preg_match('/^\d{4}-\d{2}$/', $ym) === 1)
            ->values()
            ->all();

        $baseQuery = ContentItem::query()->whereNotNull('ig_media_id');
        if ($month !== 'all' && preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) === 1) {
            $monthStart = $month.'-01';
            $nextMonthStart = Carbon::createFromFormat('Y-m', $month)->addMonthNoOverflow()->format('Y-m-01');
            $baseQuery->where('publish_date', '>=', $monthStart)->where('publish_date', '<', $nextMonthStart);
        } else {
            $month = 'all';
        }

        $formatGroups = [
            'reels' => ['reels', 'reels_shorts', 'video_reels', 'video_short', 'video'],
            'carousel' => ['carousel', 'carousel_feed'],
            'feed' => ['feed', 'single', 'single_image', 'single_feed'],
        ];
        if (isset($formatGroups[$format])) {
            $baseQuery->whereIn(DB::raw('LOWER(format)'), $formatGroups[$format]);
        } else {
            $format = 'all';
        }

        if ($q !== '') {
            $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $q).'%';
            $baseQuery->where(function ($sub) use ($like): void {
                $sub->where('title', 'like', $like)
                    ->orWhere('caption', 'like', $like)
                    ->orWhere('content_id', 'like', $like);
            });
        }

        $kpiRow = (clone $baseQuery)->selectRaw('
            COUNT(*) as total_posts,
            COUNT(reach) as measured_count,
            COALESCE(SUM(reach), 0) as total_reach,
            COALESCE(SUM(views), 0) as total_views,
            COALESCE(SUM(CASE WHEN reach > 0 THEN reach ELSE 0 END), 0) as er_reach_sum,
            COALESCE(SUM(CASE WHEN reach > 0 THEN (COALESCE(likes, 0) + COALESCE(comments_count, 0) + COALESCE(shares, 0) + COALESCE(saves, 0)) ELSE 0 END), 0) as er_interaction_sum
        ')->toBase()->first();

        $total = (int) ($kpiRow->total_posts ?? 0);
        $measuredCount = (int) ($kpiRow->measured_count ?? 0);
        $totalReach = (int) ($kpiRow->total_reach ?? 0);
        $totalViews = (int) ($kpiRow->total_views ?? 0);
        $erReachSum = (float) ($kpiRow->er_reach_sum ?? 0);
        $erInteractionSum = (float) ($kpiRow->er_interaction_sum ?? 0);
        $lastPage = max(1, (int) ceil($total / $perPage));
        $safePage = min($page, $lastPage);

        $itemsQuery = (clone $baseQuery)->select([
            'id', 'content_id', 'title', 'status', 'priority',
            'platform', 'format', 'pillar', 'pic_name', 'pic_avatar',
            'production_deadline', 'publish_date', 'publish_time', 'caption',
            'published_url', 'ig_media_id', 'ig_thumbnail_url',
            'reach', 'views', 'likes', 'comments_count', 'shares', 'saves',
        ]);

        if ($sort === 'reach') {
            $itemsQuery->orderByRaw('CASE WHEN reach IS NULL THEN 1 ELSE 0 END ASC')
                ->orderByDesc('reach')
                ->orderByDesc('id');
        } elseif ($sort === 'views') {
            $itemsQuery->orderByDesc('views')->orderByDesc('id');
        } elseif ($sort === 'er') {
            $itemsQuery->orderByRaw('CASE WHEN reach IS NULL OR reach <= 0 THEN 1 ELSE 0 END ASC')
                ->orderByRaw('(COALESCE(likes, 0) + COALESCE(comments_count, 0) + COALESCE(shares, 0) + COALESCE(saves, 0)) * 1.0 / NULLIF(reach, 0) DESC')
                ->orderByDesc('id');
        } else {
            $itemsQuery->orderByDesc('publish_date')->orderByDesc('id');
        }

        $rows = $itemsQuery
            ->offset(($safePage - 1) * $perPage)
            ->limit($perPage)
            ->toBase()
            ->get();

        $items = [];
        foreach ($rows as $row) {
            $pubDate = $row->publish_date ? substr((string) $row->publish_date, 0, 10) : '';
            $entry = [
                'id' => (string) $row->id,
                'contentId' => (string) $row->content_id,
                'title' => (string) $row->title,
                'status' => (string) $row->status,
                'priority' => (string) ($row->priority ?? 'normal'),
                'platform' => (string) ($row->platform ?? 'instagram'),
                'format' => (string) ($row->format ?? 'feed'),
                'pillar' => (string) ($row->pillar ?? 'kelembagaan'),
                'picName' => (string) ($row->pic_name ?? 'Instagram Auto-Sync'),
                'picAvatar' => (string) ($row->pic_avatar ?? ''),
                'productionDeadline' => $row->production_deadline ? substr((string) $row->production_deadline, 0, 10) : $pubDate,
                'publishDate' => $pubDate,
                'views' => ($row->reach === null && (int) ($row->views ?? 0) === 0 && ((int) ($row->likes ?? 0) > 0 || (int) ($row->comments_count ?? 0) > 0))
                    ? null
                    : (int) ($row->views ?? 0),
                'likes' => (int) ($row->likes ?? 0),
                'commentsCount' => (int) ($row->comments_count ?? 0),
                'shares' => (int) ($row->shares ?? 0),
                'hasFullDetail' => false,
            ];
            if ($row->publish_time) {
                $entry['publishTime'] = $row->publish_time;
            }
            if ($row->caption) {
                $entry['caption'] = Str::limit((string) $row->caption, 140);
            }
            if ($row->published_url) {
                $entry['publishedUrl'] = $row->published_url;
            }
            if ($row->ig_media_id) {
                $entry['igMediaId'] = $row->ig_media_id;
            }
            if ($row->ig_thumbnail_url) {
                $entry['igThumbnailUrl'] = $row->ig_thumbnail_url;
            }
            if ($row->reach !== null) {
                $entry['reach'] = (int) $row->reach;
            }
            if ($row->saves !== null) {
                $entry['saves'] = (int) $row->saves;
            }
            $items[] = $entry;
        }

        $from = $total === 0 ? 0 : (($safePage - 1) * $perPage) + 1;
        $to = min($total, ($safePage - 1) * $perPage + count($items));

        return [
            'contentItems' => $items,
            'monthOptions' => $monthOptions,
            'kpi' => [
                'totalPosts' => $total,
                'measuredCount' => $measuredCount,
                'totalReach' => $measuredCount > 0 ? $totalReach : null,
                'totalViews' => $total > 0 ? $totalViews : null,
                'avgEr' => $erReachSum > 0 ? round(($erInteractionSum / $erReachSum) * 100, 1) : null,
            ],
            'pagination' => [
                'currentPage' => $safePage,
                'lastPage' => $lastPage,
                'perPage' => $perPage,
                'total' => $total,
                'from' => $from,
                'to' => $to,
            ],
            'filters' => [
                'q' => $q,
                'month' => $month,
                'format' => $format,
                'sort' => $sort,
            ],
        ];
    }

    /**
     * Compute lightweight archive & missing-insights status for Instagram library, report, and analytics banners.
     *
     * @return array{savedCursor: string|null, dbIgCount: int, igMediaCount: int|null, missingInsightsCount: int}
     */
    public static function buildInstagramArchiveSyncState(): array
    {
        $savedCursor = Cache::get(self::instagramArchiveCursorCacheKey());
        $dbIgCount = Schema::hasTable('content_items')
            ? ContentItem::query()->whereNotNull('ig_media_id')->count()
            : 0;
        $missingInsightsCount = Schema::hasTable('content_items')
            ? ContentItem::query()->whereNotNull('ig_media_id')->whereNull('metrics_synced_at')->count()
            : 0;
        $igMediaCount = Schema::hasTable('instagram_connections')
            ? (InstagramConnection::current()->media_count ?? null)
            : null;

        return [
            'savedCursor' => is_string($savedCursor) && $savedCursor !== '' ? $savedCursor : null,
            'dbIgCount' => $dbIgCount,
            'igMediaCount' => $igMediaCount !== null ? (int) $igMediaCount : null,
            'missingInsightsCount' => $missingInsightsCount,
        ];
    }

    /**
     * Compute lightweight archive & missing-analytics status for YouTube library, report, and analytics banners.
     *
     * @return array{savedCursor: string|null, dbYtCount: int, ytVideoCount: int|null, missingAnalyticsCount: int}
     */
    public static function buildYouTubeArchiveSyncState(): array
    {
        $savedCursor = null;
        $ytVideoCount = null;
        if (Schema::hasTable('youtube_connections')) {
            try {
                $conn = YouTubeConnection::current();
                $savedCursor = is_string($conn->archive_next_page_token) && $conn->archive_next_page_token !== ''
                    ? $conn->archive_next_page_token
                    : null;
                $ytVideoCount = $conn->video_count !== null ? (int) $conn->video_count : null;
            } catch (\Throwable) {
                $savedCursor = null;
            }
        }

        $dbYtCount = Schema::hasTable('content_items')
            ? ContentItem::query()
                ->whereRaw('LOWER(platform) = ?', ['youtube'])
                ->whereNotNull('external_id')
                ->count()
            : 0;
        $missingAnalyticsCount = Schema::hasTable('content_items')
            ? ContentItem::query()
                ->whereRaw('LOWER(platform) = ?', ['youtube'])
                ->whereNotNull('external_id')
                ->whereNull('watch_time_seconds')
                ->count()
            : 0;

        return [
            'savedCursor' => $savedCursor,
            'dbYtCount' => $dbYtCount,
            'ytVideoCount' => $ytVideoCount,
            'missingAnalyticsCount' => $missingAnalyticsCount,
        ];
    }

    /**
     * Server-side paginated query for the YouTube Video & Shorts Library (`GET /youtube/library`).
     *
     * @return array{
     *   contentItems: array<int, array<string, mixed>>,
     *   monthOptions: array<int, string>,
     *   kpi: array{totalVideos: int, measuredCount: int, totalViews: int|null, totalWatchTimeHours: float|null, avgEr: float|null},
     *   pagination: array{currentPage: int, lastPage: int, perPage: int, total: int, from: int, to: int},
     *   filters: array{q: string, month: string, format: string, sort: string, date_from: string, date_to: string}
     * }
     */
    public static function queryYouTubeLibraryPage(Request $request, int $perPage = 50): array
    {
        $q = trim((string) $request->query('q', ''));
        $month = trim((string) $request->query('month', 'all')) ?: 'all';
        $format = trim((string) $request->query('format', 'all')) ?: 'all';
        $sort = trim((string) $request->query('sort', 'newest')) ?: 'newest';
        if (! in_array($sort, ['newest', 'views', 'watch_time', 'er'], true)) {
            $sort = 'newest';
        }
        $rawDateFrom = trim((string) $request->query('date_from', ''));
        $rawDateTo = trim((string) $request->query('date_to', ''));
        $dateFrom = preg_match('/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/', $rawDateFrom) === 1 ? $rawDateFrom : '';
        $dateTo = preg_match('/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/', $rawDateTo) === 1 ? $rawDateTo : '';
        if ($dateFrom !== '' && $dateTo !== '' && $dateFrom > $dateTo) {
            [$dateFrom, $dateTo] = [$dateTo, $dateFrom];
        }
        $page = max(1, (int) $request->query('page', 1));

        if (! Schema::hasTable('content_items')) {
            return [
                'contentItems' => [],
                'monthOptions' => [],
                'kpi' => ['totalVideos' => 0, 'measuredCount' => 0, 'totalViews' => null, 'totalWatchTimeHours' => null, 'avgEr' => null],
                'pagination' => ['currentPage' => 1, 'lastPage' => 1, 'perPage' => $perPage, 'total' => 0, 'from' => 0, 'to' => 0],
                'filters' => ['q' => $q, 'month' => $month, 'format' => $format, 'sort' => $sort, 'date_from' => $dateFrom, 'date_to' => $dateTo],
            ];
        }

        $monthOptions = ContentItem::query()
            ->whereRaw('LOWER(platform) = ?', ['youtube'])
            ->whereNotNull('publish_date')
            ->selectRaw('DISTINCT SUBSTR(publish_date, 1, 7) as ym')
            ->orderByDesc('ym')
            ->toBase()
            ->pluck('ym')
            ->filter(static fn ($ym): bool => is_string($ym) && preg_match('/^\d{4}-\d{2}$/', $ym) === 1)
            ->values()
            ->all();

        $baseQuery = ContentItem::query()->whereRaw('LOWER(platform) = ?', ['youtube']);
        if ($dateFrom !== '' || $dateTo !== '') {
            if ($dateFrom !== '') {
                $baseQuery->where('publish_date', '>=', $dateFrom);
            }
            if ($dateTo !== '') {
                $baseQuery->where('publish_date', '<=', $dateTo);
            }
            $month = 'all';
        } elseif ($month !== 'all' && preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) === 1) {
            $monthStart = $month.'-01';
            $nextMonthStart = Carbon::createFromFormat('Y-m', $month)->addMonthNoOverflow()->format('Y-m-01');
            $baseQuery->where('publish_date', '>=', $monthStart)->where('publish_date', '<', $nextMonthStart);
        } else {
            $month = 'all';
        }

        $formatGroups = [
            'shorts' => ['reels_shorts', 'shorts', 'reels', 'video_short'],
            'video_long' => ['video_long', 'video'],
        ];
        if (isset($formatGroups[$format])) {
            $baseQuery->whereIn(DB::raw('LOWER(format)'), $formatGroups[$format]);
        } else {
            $format = 'all';
        }

        if ($q !== '') {
            $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $q).'%';
            $baseQuery->where(function ($sub) use ($like): void {
                $sub->where('title', 'like', $like)
                    ->orWhere('caption', 'like', $like)
                    ->orWhere('content_id', 'like', $like);
            });
        }

        $kpiRow = (clone $baseQuery)->selectRaw('
            COUNT(*) as total_videos,
            SUM(CASE WHEN metrics_synced_at IS NOT NULL OR COALESCE(views, 0) > 0 THEN 1 ELSE 0 END) as measured_count,
            COALESCE(SUM(views), 0) as total_views,
            COALESCE(SUM(watch_time_seconds), 0) as total_watch_seconds,
            COALESCE(SUM(CASE WHEN views > 0 THEN views ELSE 0 END), 0) as er_views_sum,
            COALESCE(SUM(CASE WHEN views > 0 THEN (COALESCE(likes, 0) + COALESCE(comments_count, 0) + COALESCE(shares, 0)) ELSE 0 END), 0) as er_interaction_sum
        ')->toBase()->first();

        $total = (int) ($kpiRow->total_videos ?? 0);
        $measuredCount = (int) ($kpiRow->measured_count ?? 0);
        $totalViews = (int) ($kpiRow->total_views ?? 0);
        $totalWatchSeconds = (int) ($kpiRow->total_watch_seconds ?? 0);
        $erViewsSum = (float) ($kpiRow->er_views_sum ?? 0);
        $erInteractionSum = (float) ($kpiRow->er_interaction_sum ?? 0);
        $lastPage = max(1, (int) ceil($total / $perPage));
        $safePage = min($page, $lastPage);

        $itemsQuery = (clone $baseQuery)->select([
            'id', 'content_id', 'title', 'status', 'priority',
            'platform', 'format', 'pillar', 'pic_name', 'pic_avatar',
            'production_deadline', 'publish_date', 'publish_time', 'caption',
            'published_url', 'external_id', 'external_thumbnail_url',
            'duration_seconds', 'watch_time_seconds', 'avg_view_duration_seconds', 'subscribers_gained',
            'views', 'likes', 'comments_count', 'shares', 'metrics_synced_at',
        ]);

        if ($sort === 'views') {
            $itemsQuery->orderByDesc('views')->orderByDesc('id');
        } elseif ($sort === 'watch_time') {
            $itemsQuery->orderByRaw('CASE WHEN watch_time_seconds IS NULL THEN 1 ELSE 0 END ASC')
                ->orderByDesc('watch_time_seconds')
                ->orderByDesc('id');
        } elseif ($sort === 'er') {
            $itemsQuery->orderByRaw('CASE WHEN views IS NULL OR views <= 0 THEN 1 ELSE 0 END ASC')
                ->orderByRaw('(COALESCE(likes, 0) + COALESCE(comments_count, 0) + COALESCE(shares, 0)) * 1.0 / NULLIF(views, 0) DESC')
                ->orderByDesc('id');
        } else {
            $itemsQuery->orderByDesc('publish_date')->orderByDesc('id');
        }

        $rows = $itemsQuery
            ->offset(($safePage - 1) * $perPage)
            ->limit($perPage)
            ->toBase()
            ->get();

        $items = [];
        foreach ($rows as $row) {
            $pubDate = $row->publish_date ? substr((string) $row->publish_date, 0, 10) : '';
            $entry = [
                'id' => (string) $row->id,
                'contentId' => (string) $row->content_id,
                'title' => (string) $row->title,
                'status' => (string) $row->status,
                'priority' => (string) ($row->priority ?? 'normal'),
                'platform' => (string) ($row->platform ?? 'youtube'),
                'format' => (string) ($row->format ?? 'video_long'),
                'pillar' => (string) ($row->pillar ?? 'edukasi'),
                'picName' => (string) ($row->pic_name ?? 'Tim HUMAS'),
                'picAvatar' => (string) ($row->pic_avatar ?? ''),
                'productionDeadline' => $row->production_deadline ? substr((string) $row->production_deadline, 0, 10) : $pubDate,
                'publishDate' => $pubDate,
                'views' => (int) ($row->views ?? 0),
                'likes' => (int) ($row->likes ?? 0),
                'commentsCount' => (int) ($row->comments_count ?? 0),
                'shares' => (int) ($row->shares ?? 0),
                'hasFullDetail' => false,
            ];
            if ($row->publish_time) {
                $entry['publishTime'] = $row->publish_time;
            }
            if ($row->caption) {
                $entry['caption'] = Str::limit((string) $row->caption, 140);
            }
            if ($row->published_url) {
                $entry['publishedUrl'] = $row->published_url;
            }
            if ($row->external_id) {
                $entry['externalId'] = $row->external_id;
            }
            if ($row->external_thumbnail_url) {
                $entry['externalThumbnailUrl'] = $row->external_thumbnail_url;
            }
            if ($row->duration_seconds !== null) {
                $entry['durationSeconds'] = (int) $row->duration_seconds;
            }
            if ($row->watch_time_seconds !== null) {
                $entry['watchTimeSeconds'] = (int) $row->watch_time_seconds;
            }
            if ($row->avg_view_duration_seconds !== null) {
                $entry['avgViewDurationSeconds'] = (float) $row->avg_view_duration_seconds;
            }
            if ($row->subscribers_gained !== null) {
                $entry['subscribersGained'] = (int) $row->subscribers_gained;
            }
            if ($row->metrics_synced_at) {
                $entry['metricsSyncedAt'] = (string) $row->metrics_synced_at;
            }
            $items[] = $entry;
        }

        $from = $total === 0 ? 0 : (($safePage - 1) * $perPage) + 1;
        $to = min($total, ($safePage - 1) * $perPage + count($items));

        return [
            'contentItems' => $items,
            'monthOptions' => $monthOptions,
            'kpi' => [
                'totalVideos' => $total,
                'measuredCount' => $measuredCount,
                'totalViews' => $measuredCount > 0 ? $totalViews : null,
                'totalWatchTimeHours' => $totalWatchSeconds > 0 ? round($totalWatchSeconds / 3600, 1) : null,
                'avgEr' => $erViewsSum > 0 ? round(($erInteractionSum / $erViewsSum) * 100, 1) : null,
            ],
            'pagination' => [
                'currentPage' => $safePage,
                'lastPage' => $lastPage,
                'perPage' => $perPage,
                'total' => $total,
                'from' => $from,
                'to' => $to,
            ],
            'filters' => [
                'q' => $q,
                'month' => $month,
                'format' => $format,
                'sort' => $sort,
                'date_from' => $dateFrom,
                'date_to' => $dateTo,
            ],
        ];
    }

    /**
     * Ensure the SPARC v3 operational workspace state is initialized in session.
     *
     * @param  array{includePublications?: bool, includeRelations?: bool, liteRelations?: bool, month?: string|null, currentMonth?: string|null, publishedLimit?: int|null, dateFrom?: string|null, dateTo?: string|null, platformFilter?: string|null, formatFilter?: string|null}  $options
     * @return array<string, mixed>
     */
    public static function hydrateWorkspace(Request $request, array $options = []): array
    {
        $includePublications = (bool) ($options['includePublications'] ?? true);
        $includeRelations = (bool) ($options['includeRelations'] ?? true);
        $liteRelations = (bool) ($options['liteRelations'] ?? false);
        $scopeMonth = isset($options['month']) && is_string($options['month']) ? $options['month'] : null;
        $scopeCurrentMonth = isset($options['currentMonth']) && is_string($options['currentMonth']) ? $options['currentMonth'] : null;
        $publishedLimit = array_key_exists('publishedLimit', $options) && $options['publishedLimit'] !== null ? (int) $options['publishedLimit'] : null;
        $dateFrom = isset($options['dateFrom']) && is_string($options['dateFrom']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $options['dateFrom']) === 1 ? $options['dateFrom'] : null;
        $dateTo = isset($options['dateTo']) && is_string($options['dateTo']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $options['dateTo']) === 1 ? $options['dateTo'] : null;
        $platformFilter = isset($options['platformFilter']) && is_string($options['platformFilter']) && $options['platformFilter'] !== '' && $options['platformFilter'] !== 'all'
            ? strtolower(trim($options['platformFilter']))
            : null;
        $formatFilter = isset($options['formatFilter']) && is_string($options['formatFilter']) && in_array($options['formatFilter'], ['reels', 'feed', 'carousel'], true)
            ? $options['formatFilter']
            : null;
        $cacheAttrKey = sprintf(
            '_sparc_hydrated_workspace_%d_%d_%d_%s_%s_%s_%s_%s_%s_%s',
            $includePublications ? 1 : 0,
            $includeRelations ? 1 : 0,
            $liteRelations ? 1 : 0,
            $scopeMonth ?? 'all',
            $scopeCurrentMonth ?? 'none',
            $publishedLimit !== null ? (string) $publishedLimit : 'unlim',
            $dateFrom ?? 'none',
            $dateTo ?? 'none',
            $platformFilter ?? 'all',
            $formatFilter ?? 'all'
        );
        if ($request->isMethodSafe() && $request->attributes->has($cacheAttrKey)) {
            /** @var array<string, mixed> $cachedState */
            $cachedState = $request->attributes->get($cacheAttrKey);

            return $cachedState;
        }

        if (! $request->hasSession()) {
            return self::defaultSeed();
        }
        $session = $request->session();

        $authCtx = self::resolveAuthContextData($request);
        $currentUser = $authCtx['currentUser'];
        $activeRole = $authCtx['activeRole'];
        $personas = self::rolePersonas();

        /** @var array<int, array<string, mixed>> $contentItems */
        $contentItems = $session->get('sparc_v3.content_items', []);

        /** @var array<int, array<string, mixed>> $legacyItems */
        $legacyItems = $session->get('sparc.planner_items', []);
        /** @var array<string, array<string, mixed>> $legacyUpdates */
        $legacyUpdates = $session->get('sparc.planner_updates', []);
        /** @var array<int, string> $legacyDeleted */
        $legacyDeleted = $session->get('sparc.deleted_planner_ids', []);

        $existingSessionItemIds = [];
        foreach ($contentItems as $c) {
            if (isset($c['id'])) {
                $existingSessionItemIds[(string) $c['id']] = true;
            }
        }

        foreach ($legacyItems as $idx => $legacy) {
            $legacyId = (string) ($legacy['id'] ?? 'legacy-'.$idx);
            if (! isset($existingSessionItemIds[$legacyId])) {
                $existingSessionItemIds[$legacyId] = true;
                array_unshift($contentItems, [
                    'id' => $legacyId,
                    'contentId' => sprintf('SPARC-2026-%04d', count($contentItems) + 1),
                    'ticketId' => $legacy['ticketId'] ?? null,
                    'title' => (string) ($legacy['title'] ?? 'Konten Baru'),
                    'status' => self::normalizeStatus((string) ($legacy['status'] ?? 'inbox')),
                    'priority' => 'normal',
                    'platform' => (string) ($legacy['platform'] ?? 'instagram'),
                    'format' => (string) ($legacy['format'] ?? 'reels_shorts'),
                    'pillar' => (string) ($legacy['pillar'] ?? 'edukasi'),
                    'picName' => (string) ($legacy['picName'] ?? $currentUser['name'] ?? 'Tim HUMAS'),
                    'picRole' => 'planner',
                    'picAvatar' => (string) ($legacy['picAvatar'] ?? $currentUser['avatar']),
                    'productionDeadline' => (string) ($legacy['publishDate'] ?? '2026-10-30'),
                    'publishDate' => (string) ($legacy['publishDate'] ?? '2026-11-01'),
                    'publishTime' => '10:00',
                    'activityTitle' => null,
                    'campaignTitle' => 'Komunikasi Publik Q4',
                    'brief' => (string) ($legacy['caption'] ?? ''),
                    'caption' => (string) ($legacy['caption'] ?? ''),
                    'publishedUrl' => (string) ($legacy['publishedUrl'] ?? ''),
                    'tasks' => [],
                    'comments' => [],
                    'history' => [
                        [
                            'id' => 'h-'.Str::lower(Str::random(5)),
                            'fromStatus' => null,
                            'toStatus' => self::normalizeStatus((string) ($legacy['status'] ?? 'inbox')),
                            'actor' => (string) ($legacy['picName'] ?? $currentUser['name'] ?? 'Tim HUMAS'),
                            'timestamp' => 'Baru saja',
                            'note' => 'Item dibuat melalui alur cepat.',
                        ],
                    ],
                ]);
            }
        }

        $contentItems = array_values(array_filter(
            array_map(function (array $item) use ($legacyUpdates): array {
                $id = (string) ($item['id'] ?? '');
                if (isset($legacyUpdates[$id])) {
                    $patch = $legacyUpdates[$id];
                    if (isset($patch['status'])) {
                        $patch['status'] = self::normalizeStatus((string) $patch['status']);
                    }
                    $item = array_merge($item, $patch);
                }

                return $item;
            }, $contentItems),
            fn (array $item): bool => ! in_array((string) ($item['id'] ?? ''), $legacyDeleted, true)
        ));

        /** @var array<int, array<string, mixed>> $publications */
        $publications = $session->get('sparc_v3.publications', []);
        /** @var array<string, array<int, array<string, mixed>>> $dbChecklists */
        $dbChecklists = $session->get('sparc_v3.db_pub_checklists', []);

        if (Schema::hasTable('content_items')) {
            try {
                if (Schema::hasTable('haloapu_tickets') && (app()->runningUnitTests() || Cache::add('sparc_halo_autoconvert_lock', true, now()->addSeconds(30)))) {
                    $unconverted = HaloApuTicket::whereNull('content_item_id')
                        ->where('sync_status', '!=', 'ignored')
                        ->limit(10)
                        ->get();
                    if ($unconverted->isNotEmpty()) {
                        $haloService = app(HaloApuClientService::class);
                        foreach ($unconverted as $uTicket) {
                            $haloService->autoConvertToInbox($uTicket, keepPendingSyncStatus: true);
                        }
                    }
                }

                if (! $includeRelations || $liteRelations) {
                    $rowsQuery = ContentItem::query()
                        ->select([
                            'id', 'content_id', 'ticket_id', 'title', 'status', 'priority',
                            'platform', 'format', 'pillar', 'pic_name', 'pic_role', 'pic_avatar',
                            'production_deadline', 'publish_date', 'publish_time', 'activity_title', 'campaign_title',
                            'brief', 'caption', 'published_url', 'ig_media_id', 'ig_media_url', 'ig_thumbnail_url',
                            'external_id', 'external_media_url', 'external_thumbnail_url',
                            'duration_seconds', 'watch_time_seconds', 'avg_view_duration_seconds',
                            'subscribers_gained', 'impressions', 'clicks',
                            'ref_design_url', 'result_design_url', 'revision_note', 'performance_notes',
                            'reach', 'views', 'likes', 'comments_count', 'shares', 'saves',
                            'reels_watch_time', 'reels_avg_watch_time', 'is_ad_boosted', 'ad_spend',
                            'metrics_synced_at', 'grid_position', 'kanban_order', 'created_by',
                        ]);

                    if ($scopeMonth !== null && $scopeCurrentMonth !== null) {
                        $monthStart = $scopeMonth.'-01';
                        $nextMonthStart = Carbon::createFromFormat('Y-m', $scopeMonth)->addMonthNoOverflow()->format('Y-m-01');
                        $rowsQuery->where(function ($q) use ($monthStart, $nextMonthStart, $scopeMonth, $scopeCurrentMonth): void {
                            $q->where(function ($qm) use ($monthStart, $nextMonthStart): void {
                                $qm->where('publish_date', '>=', $monthStart)
                                    ->where('publish_date', '<', $nextMonthStart);
                            });
                            if ($scopeMonth === $scopeCurrentMonth) {
                                $q->orWhereNull('publish_date')
                                    ->orWhere(function ($qCarry) use ($monthStart): void {
                                        $qCarry->where('publish_date', '<', $monthStart)
                                            ->where('status', '!=', 'published');
                                    });
                            }
                        });
                    }

                    if ($publishedLimit !== null && $scopeMonth === null) {
                        $activeRows = (clone $rowsQuery)
                            ->where('status', '!=', 'published')
                            ->orderByDesc('publish_date')
                            ->orderByDesc('id')
                            ->toBase()
                            ->get();
                        if ($publishedLimit > 0) {
                            $pubQuery = (clone $rowsQuery)->where('status', 'published');
                            if ($dateFrom !== null) {
                                $pubQuery->where('publish_date', '>=', $dateFrom);
                            }
                            if ($dateTo !== null) {
                                $pubQuery->where('publish_date', '<=', $dateTo);
                            }
                            if ($platformFilter !== null) {
                                $pubQuery->whereRaw('LOWER(platform) = ?', [$platformFilter]);
                            }
                            if ($formatFilter !== null) {
                                $formatGroups = [
                                    'reels' => ['reels', 'reels_shorts', 'video_reels', 'video_short', 'video', 'video_long', 'shorts'],
                                    'carousel' => ['carousel', 'carousel_feed'],
                                    'feed' => ['feed', 'single', 'single_image', 'single_feed'],
                                ];
                                $pubQuery->whereIn(DB::raw('LOWER(format)'), $formatGroups[$formatFilter]);
                            }
                            $pubRows = $pubQuery
                                ->orderByDesc('publish_date')
                                ->orderByDesc('id')
                                ->limit($publishedLimit)
                                ->toBase()
                                ->get();
                            $rows = $activeRows->concat($pubRows);
                        } else {
                            $rows = $activeRows;
                        }
                    } else {
                        $rows = $rowsQuery
                            ->orderByDesc('publish_date')
                            ->orderByDesc('id')
                            ->toBase()
                            ->get();
                    }

                    $tasksByItemId = [];
                    if ($liteRelations && Schema::hasTable('content_tasks')) {
                        $taskRows = ContentTask::query()
                            ->select(['id', 'content_item_id', 'title', 'task_type', 'status', 'assigned_to', 'due_date'])
                            ->toBase()
                            ->get();
                        foreach ($taskRows as $t) {
                            $tasksByItemId[(string) $t->content_item_id][] = [
                                'id' => (string) $t->id,
                                'title' => (string) $t->title,
                                'taskType' => (string) $t->task_type,
                                'status' => (string) $t->status,
                                'assignedTo' => (string) $t->assigned_to,
                                'dueDate' => $t->due_date ? substr((string) $t->due_date, 0, 10) : '',
                            ];
                        }
                    }

                    $ticketsByItemId = [];
                    if (Schema::hasTable('haloapu_tickets')) {
                        $ticketRows = HaloApuTicket::query()
                            ->whereNotNull('content_item_id')
                            ->select([
                                'id', 'content_item_id', 'haloapu_ticket_id', 'haloapu_status',
                                'is_result_accepted', 'revision_count', 'deliverable_url',
                                'requester_name', 'requester_unit', 'requester_avatar', 'assigned_operator_name',
                            ])
                            ->toBase()
                            ->get();
                        foreach ($ticketRows as $tk) {
                            $ticketsByItemId[(string) $tk->content_item_id] = $tk;
                        }
                    }

                    $haloBaseUrl = 'http://127.0.0.1:8001';
                    if (! empty($ticketsByItemId) && Schema::hasTable('haloapu_connections')) {
                        $haloBaseUrl = rtrim((string) (HaloApuConnection::current()->base_url ?: 'http://127.0.0.1:8001'), '/');
                    }

                    $existingContentById = [];
                    $existingContentByCode = [];
                    foreach ($contentItems as $c) {
                        if (isset($c['id']) && $c['id'] !== '') {
                            $existingContentById[(string) $c['id']] = true;
                        }
                        if (! empty($c['contentId'])) {
                            $existingContentByCode[(string) $c['contentId']] = true;
                        }
                    }

                    $pubIdxByContentItemId = [];
                    $pubIdxByCodePlatform = [];
                    if ($includePublications) {
                        foreach ($publications as $pIdx => $existingPub) {
                            if (! empty($existingPub['contentItemId'])) {
                                $pubIdxByContentItemId[(string) $existingPub['contentItemId']] = $pIdx;
                            }
                            if (! empty($existingPub['contentId'])) {
                                $cpKey = strtolower((string) $existingPub['contentId']).'|'.strtolower((string) ($existingPub['platform'] ?? ''));
                                $pubIdxByCodePlatform[$cpKey] = $pIdx;
                            }
                        }
                    }

                    foreach ($rows as $row) {
                        $idStr = (string) $row->id;
                        $codeStr = (string) ($row->content_id ?? '');
                        $ticket = $ticketsByItemId[$idStr] ?? null;
                        $pubDate = $row->publish_date ? substr((string) $row->publish_date, 0, 10) : null;
                        $prodDeadline = $row->production_deadline ? substr((string) $row->production_deadline, 0, 10) : null;

                        if (($idStr === '' || ! isset($existingContentById[$idStr])) && ($codeStr === '' || ! isset($existingContentByCode[$codeStr]))) {
                            $requesterName = $ticket?->requester_name ? trim((string) $ticket->requester_name) : null;
                            $requesterUnit = $ticket?->requester_unit ? trim((string) $ticket->requester_unit) : null;
                            $requesterAvatar = null;
                            if ($ticket && $requesterName) {
                                $rawAvatar = trim((string) ($ticket->requester_avatar ?? ''));
                                if ($rawAvatar !== '') {
                                    if (! str_starts_with($rawAvatar, 'http')) {
                                        $requesterAvatar = $haloBaseUrl.'/'.ltrim($rawAvatar, '/');
                                    } elseif (str_contains($rawAvatar, ':8000/storage/avatars/')) {
                                        $requesterAvatar = str_replace(':8000/storage/avatars/', ':8001/storage/avatars/', $rawAvatar);
                                    } else {
                                        $requesterAvatar = $rawAvatar;
                                    }
                                } else {
                                    $requesterAvatar = 'https://ui-avatars.com/api/?name='.urlencode($requesterName).'&background=1546D8&color=fff&size=96&bold=true';
                                }
                            }

                            $picAvatar = trim((string) ($row->pic_avatar ?? ''));
                            $isLiveRow = $row->status === 'published';
                            $entry = [
                                'id' => $idStr,
                                'contentId' => $codeStr,
                                'title' => (string) $row->title,
                                'status' => (string) $row->status,
                                'priority' => (string) $row->priority,
                                'platform' => (string) $row->platform,
                                'format' => (string) $row->format,
                                'pillar' => (string) $row->pillar,
                                'picName' => (string) $row->pic_name,
                                'picRole' => (string) $row->pic_role,
                                'picAvatar' => $picAvatar,
                                'productionDeadline' => $prodDeadline ?? '',
                                'publishDate' => $pubDate ?? '',
                                'views' => (int) ($row->views ?? 0),
                                'likes' => (int) ($row->likes ?? 0),
                                'commentsCount' => (int) ($row->comments_count ?? 0),
                                'shares' => (int) ($row->shares ?? 0),
                                'hasFullDetail' => false,
                            ];
                            if (! empty($tasksByItemId[$idStr])) {
                                $entry['tasks'] = $tasksByItemId[$idStr];
                            }
                            if ($row->ticket_id !== null) {
                                $entry['ticketId'] = $row->ticket_id;
                            }
                            if ($ticket) {
                                $entry['haloapuTicketId'] = $ticket->haloapu_ticket_id;
                                $entry['haloapuStatus'] = $ticket->haloapu_status;
                                $entry['isResultAccepted'] = (bool) $ticket->is_result_accepted;
                                $entry['revisionCount'] = $ticket->revision_count;
                                $entry['deliverableUrl'] = $ticket->deliverable_url;
                                $entry['haloApuDbId'] = (string) $ticket->id;
                                $entry['requesterName'] = $requesterName;
                                $entry['requesterUnit'] = $requesterUnit;
                                $entry['requesterAvatar'] = $requesterAvatar;
                                $entry['assignedOperatorName'] = $ticket->assigned_operator_name ? trim((string) $ticket->assigned_operator_name) : null;
                            }
                            if ($row->publish_time) {
                                $entry['publishTime'] = $row->publish_time;
                            }
                            if ($row->activity_title) {
                                $entry['activityTitle'] = $row->activity_title;
                            }
                            if ($row->campaign_title) {
                                $entry['campaignTitle'] = $row->campaign_title;
                            }
                            if ($row->brief) {
                                $entry['brief'] = $isLiveRow ? Str::limit((string) $row->brief, 140) : $row->brief;
                            }
                            if ($row->caption) {
                                $entry['caption'] = $isLiveRow ? Str::limit((string) $row->caption, 140) : $row->caption;
                            }
                            if ($row->published_url) {
                                $entry['publishedUrl'] = $row->published_url;
                            }
                            if ($row->ig_media_id) {
                                $entry['igMediaId'] = $row->ig_media_id;
                            }
                            if ($row->ig_media_url) {
                                $entry['igMediaUrl'] = $row->ig_media_url;
                            }
                            if ($row->ig_thumbnail_url) {
                                $entry['igThumbnailUrl'] = $row->ig_thumbnail_url;
                            }
                            if ($row->external_id) {
                                $entry['externalId'] = $row->external_id;
                            }
                            if ($row->external_media_url) {
                                $entry['externalMediaUrl'] = $row->external_media_url;
                            }
                            if ($row->external_thumbnail_url) {
                                $entry['externalThumbnailUrl'] = $row->external_thumbnail_url;
                            }
                            if ($row->duration_seconds !== null) {
                                $entry['durationSeconds'] = (int) $row->duration_seconds;
                            }
                            if ($row->watch_time_seconds !== null) {
                                $entry['watchTimeSeconds'] = (int) $row->watch_time_seconds;
                            }
                            if ($row->avg_view_duration_seconds !== null) {
                                $entry['avgViewDurationSeconds'] = (float) $row->avg_view_duration_seconds;
                            }
                            if ($row->subscribers_gained !== null) {
                                $entry['subscribersGained'] = (int) $row->subscribers_gained;
                            }
                            if ($row->impressions !== null) {
                                $entry['impressions'] = (int) $row->impressions;
                            }
                            if ($row->clicks !== null) {
                                $entry['clicks'] = (int) $row->clicks;
                            }
                            if ($row->metrics_synced_at) {
                                $entry['metricsSyncedAt'] = (string) $row->metrics_synced_at;
                            }
                            if ($row->ref_design_url) {
                                $entry['refDesignUrl'] = $row->ref_design_url;
                            }
                            if ($row->result_design_url) {
                                $entry['resultDesignUrl'] = $row->result_design_url;
                            }
                            if ($row->revision_note) {
                                $entry['revisionNote'] = $row->revision_note;
                            }
                            if ($row->performance_notes) {
                                $entry['performanceNotes'] = $row->performance_notes;
                            }
                            if ($row->reach !== null) {
                                $entry['reach'] = (int) $row->reach;
                            }
                            if ($row->saves !== null) {
                                $entry['saves'] = (int) $row->saves;
                            }
                            if ($row->reels_watch_time !== null) {
                                $entry['reelsWatchTime'] = (int) $row->reels_watch_time;
                            }
                            if ($row->reels_avg_watch_time !== null) {
                                $entry['reelsAvgWatchTime'] = (float) $row->reels_avg_watch_time;
                            }
                            if ($row->is_ad_boosted) {
                                $entry['isAdBoosted'] = true;
                            }
                            if ($row->ad_spend !== null) {
                                $entry['adSpend'] = (float) $row->ad_spend;
                            }
                            if ($row->grid_position !== null) {
                                $entry['gridPosition'] = (int) $row->grid_position;
                            }
                            $entry['kanbanOrder'] = $row->kanban_order !== null ? (int) $row->kanban_order : null;
                            if ($row->created_by) {
                                $entry['createdBy'] = (string) $row->created_by;
                            }
                            $contentItems[] = $entry;
                            if ($idStr !== '') {
                                $existingContentById[$idStr] = true;
                            }
                            if ($codeStr !== '') {
                                $existingContentByCode[$codeStr] = true;
                            }
                        }

                        if (! $includePublications || ! in_array($row->status, ['ready_to_publish', 'published'], true)) {
                            continue;
                        }

                        $matchedPubIdx = null;
                        if (isset($pubIdxByContentItemId[$idStr])) {
                            $matchedPubIdx = $pubIdxByContentItemId[$idStr];
                        } elseif ($codeStr !== '') {
                            $cpKey = strtolower($codeStr).'|'.strtolower((string) $row->platform);
                            if (isset($pubIdxByCodePlatform[$cpKey])) {
                                $matchedPubIdx = $pubIdxByCodePlatform[$cpKey];
                            }
                        }

                        $hasApiMetrics = $row->metrics_synced_at !== null
                            || $row->reach !== null
                            || (int) $row->views > 0
                            || (int) $row->likes > 0
                            || (int) $row->comments_count > 0
                            || (int) $row->shares > 0
                            || $row->saves !== null;

                        $effectiveReach = $row->reach !== null ? (int) $row->reach : null;
                        $rawViews = (int) $row->views;
                        $effectiveViews = ($row->reach === null && $rawViews === 0 && ((int) $row->likes > 0 || (int) $row->comments_count > 0))
                            ? null
                            : $rawViews;
                        $effectiveImpressions = $row->impressions !== null
                            ? (int) $row->impressions
                            : ((int) $row->views > 0 ? (int) $row->views : $effectiveReach);

                        $schedStr = ($pubDate ?? now()->toDateString()).' '.($row->publish_time ?: '10:00');
                        $recordedAtStr = $row->metrics_synced_at
                            ? Carbon::parse((string) $row->metrics_synced_at)->format('Y-m-d H:i')
                            : $schedStr;

                        if ($matchedPubIdx !== null) {
                            if ($row->status === 'published' && empty($publications[$matchedPubIdx]['publishedUrl']) && ! empty($row->published_url)) {
                                $publications[$matchedPubIdx]['publishedUrl'] = $row->published_url;
                            }
                            $existingMetricSource = (string) ($publications[$matchedPubIdx]['metrics']['source'] ?? 'api');
                            if ($row->status === 'published' && $hasApiMetrics && $row->metrics_synced_at !== null && $existingMetricSource === 'api') {
                                $publications[$matchedPubIdx]['metrics'] = [
                                    'reach' => $effectiveReach,
                                    'impressions' => $effectiveImpressions,
                                    'views' => $effectiveViews,
                                    'likes' => (int) $row->likes,
                                    'comments' => (int) $row->comments_count,
                                    'shares' => (int) $row->shares,
                                    'saves' => $row->saves !== null ? (int) $row->saves : null,
                                    'clicks' => $publications[$matchedPubIdx]['metrics']['clicks'] ?? null,
                                    'source' => 'api',
                                    'recordedAt' => $recordedAtStr,
                                ];
                            }

                            continue;
                        }

                        $synId = 'pub-db-'.$idStr;
                        $isLive = $row->status === 'published';
                        $newPubIdx = count($publications);
                        $publications[] = [
                            'id' => $synId,
                            'contentItemId' => $idStr,
                            'contentId' => $codeStr,
                            'title' => (string) $row->title,
                            'platform' => (string) $row->platform,
                            'format' => (string) $row->format,
                            'caption' => $row->caption ? Str::limit((string) $row->caption, 140) : '',
                            'mediaPreviewUrl' => $row->result_design_url ?: $row->ig_thumbnail_url ?: $row->external_thumbnail_url ?: $row->ig_media_url,
                            'scheduledAt' => $schedStr,
                            'publishedActualAt' => $isLive ? $schedStr : null,
                            'publishedUrl' => $row->published_url,
                            'picName' => (string) ($row->pic_name ?: 'Tim HUMAS'),
                            'checklist' => $isLive
                                ? []
                                : ($dbChecklists[$synId] ?? self::defaultChecklistForPlatform((string) $row->platform)),
                            'metrics' => ($isLive && $hasApiMetrics) ? [
                                'reach' => $effectiveReach,
                                'impressions' => $effectiveImpressions,
                                'views' => $effectiveViews,
                                'likes' => (int) $row->likes,
                                'comments' => (int) $row->comments_count,
                                'shares' => (int) $row->shares,
                                'saves' => $row->saves !== null ? (int) $row->saves : null,
                                'clicks' => null,
                                'source' => $row->metrics_synced_at !== null ? 'api' : 'manual',
                                'recordedAt' => $recordedAtStr,
                            ] : null,
                        ];
                        $pubIdxByContentItemId[$idStr] = $newPubIdx;
                        if ($codeStr !== '') {
                            $pubIdxByCodePlatform[strtolower($codeStr).'|'.strtolower((string) $row->platform)] = $newPubIdx;
                        }
                    }
                    unset($rows, $tasksByItemId, $ticketsByItemId);
                } else {
                    $relations = [
                        'tasks',
                        'comments' => static fn ($q) => $q->latest('id')->limit(20),
                        'history' => static fn ($q) => $q->reorder('id', 'desc')->limit(15),
                        'haloApuTicket',
                    ];
                    $dbQuery = ContentItem::with($relations);

                    if ($scopeMonth !== null && $scopeCurrentMonth !== null) {
                        $monthStart = $scopeMonth.'-01';
                        $nextMonthStart = Carbon::createFromFormat('Y-m', $scopeMonth)->addMonthNoOverflow()->format('Y-m-01');
                        $dbQuery->where(function ($q) use ($monthStart, $nextMonthStart, $scopeMonth, $scopeCurrentMonth): void {
                            $q->where(function ($qm) use ($monthStart, $nextMonthStart): void {
                                $qm->where('publish_date', '>=', $monthStart)
                                    ->where('publish_date', '<', $nextMonthStart);
                            });
                            if ($scopeMonth === $scopeCurrentMonth) {
                                $q->orWhereNull('publish_date')
                                    ->orWhere(function ($qCarry) use ($monthStart): void {
                                        $qCarry->where('publish_date', '<', $monthStart)
                                            ->where('status', '!=', 'published');
                                    });
                            }
                        });
                    }

                    $dbItems = $dbQuery
                        ->orderByDesc('publish_date')
                        ->orderByDesc('id')
                        ->get();

                    $resolvedDbItems = ContentItemResource::collection($dbItems)->resolve();
                    $existingContentById = [];
                    $existingContentByCode = [];
                    foreach ($contentItems as $c) {
                        if (isset($c['id']) && $c['id'] !== '') {
                            $existingContentById[(string) $c['id']] = true;
                        }
                        if (! empty($c['contentId'])) {
                            $existingContentByCode[(string) $c['contentId']] = true;
                        }
                    }
                    foreach ($resolvedDbItems as $dbArr) {
                        $dbIdKey = (string) ($dbArr['id'] ?? '');
                        $dbCodeKey = (string) ($dbArr['contentId'] ?? '');
                        if (($dbIdKey !== '' && isset($existingContentById[$dbIdKey])) || ($dbCodeKey !== '' && isset($existingContentByCode[$dbCodeKey]))) {
                            continue;
                        }
                        $contentItems[] = $dbArr;
                        if ($dbIdKey !== '') {
                            $existingContentById[$dbIdKey] = true;
                        }
                        if ($dbCodeKey !== '') {
                            $existingContentByCode[$dbCodeKey] = true;
                        }
                    }

                    if ($includePublications) {
                        $pubIdxByContentItemId = [];
                        $pubIdxByCodePlatform = [];
                        foreach ($publications as $pIdx => $existingPub) {
                            if (! empty($existingPub['contentItemId'])) {
                                $pubIdxByContentItemId[(string) $existingPub['contentItemId']] = $pIdx;
                            }
                            if (! empty($existingPub['contentId'])) {
                                $cpKey = strtolower((string) $existingPub['contentId']).'|'.strtolower((string) ($existingPub['platform'] ?? ''));
                                $pubIdxByCodePlatform[$cpKey] = $pIdx;
                            }
                        }

                        foreach ($dbItems as $dbItem) {
                            if (! in_array($dbItem->status, ['ready_to_publish', 'published'], true)) {
                                continue;
                            }

                            $matchedPubIdx = null;
                            $dbItemIdStr = (string) $dbItem->id;
                            if (isset($pubIdxByContentItemId[$dbItemIdStr])) {
                                $matchedPubIdx = $pubIdxByContentItemId[$dbItemIdStr];
                            } elseif (! empty($dbItem->content_id)) {
                                $cpKey = strtolower((string) $dbItem->content_id).'|'.strtolower((string) $dbItem->platform);
                                if (isset($pubIdxByCodePlatform[$cpKey])) {
                                    $matchedPubIdx = $pubIdxByCodePlatform[$cpKey];
                                }
                            }
                            $hasApiMetrics = $dbItem->metrics_synced_at !== null
                                || $dbItem->reach !== null
                                || (int) $dbItem->views > 0
                                || (int) $dbItem->likes > 0
                                || (int) $dbItem->comments_count > 0
                                || (int) $dbItem->shares > 0
                                || $dbItem->saves !== null;

                            $effectiveReach = $dbItem->reach !== null ? (int) $dbItem->reach : null;
                            $rawViews = (int) $dbItem->views;
                            $effectiveViews = ($dbItem->reach === null && $rawViews === 0 && ((int) $dbItem->likes > 0 || (int) $dbItem->comments_count > 0))
                                ? null
                                : $rawViews;
                            $effectiveImpressions = (int) $dbItem->views > 0 ? (int) $dbItem->views : $effectiveReach;

                            $schedStr = ($dbItem->publish_date?->toDateString() ?? now()->toDateString()).' '.($dbItem->publish_time ?: '10:00');

                            if ($matchedPubIdx !== null) {
                                if ($dbItem->status === 'published' && empty($publications[$matchedPubIdx]['publishedUrl']) && ! empty($dbItem->published_url)) {
                                    $publications[$matchedPubIdx]['publishedUrl'] = $dbItem->published_url;
                                }
                                $existingMetricSource = (string) ($publications[$matchedPubIdx]['metrics']['source'] ?? 'api');
                                if ($dbItem->status === 'published' && $hasApiMetrics && $dbItem->metrics_synced_at !== null && $existingMetricSource === 'api') {
                                    $publications[$matchedPubIdx]['metrics'] = [
                                        'reach' => $effectiveReach,
                                        'impressions' => $effectiveImpressions,
                                        'views' => $effectiveViews,
                                        'comments' => (int) $dbItem->comments_count,
                                        'shares' => (int) $dbItem->shares,
                                        'saves' => $dbItem->saves !== null ? (int) $dbItem->saves : null,
                                        'clicks' => $publications[$matchedPubIdx]['metrics']['clicks'] ?? null,
                                        'source' => 'api',
                                        'recordedAt' => $dbItem->metrics_synced_at->format('Y-m-d H:i'),
                                    ];
                                }

                                continue;
                            }

                            $synId = 'pub-db-'.$dbItem->id;
                            $isLive = $dbItem->status === 'published';
                            $newPubIdx = count($publications);
                            $publications[] = [
                                'id' => $synId,
                                'contentItemId' => (string) $dbItem->id,
                                'contentId' => (string) $dbItem->content_id,
                                'title' => (string) $dbItem->title,
                                'platform' => (string) $dbItem->platform,
                                'format' => (string) $dbItem->format,
                                'caption' => $dbItem->caption ? Str::limit((string) $dbItem->caption, 140) : '',
                                'mediaPreviewUrl' => $dbItem->result_design_url ?: $dbItem->ig_thumbnail_url ?: $dbItem->external_thumbnail_url ?: $dbItem->ig_media_url,
                                'scheduledAt' => $schedStr,
                                'publishedActualAt' => $isLive ? $schedStr : null,
                                'publishedUrl' => $dbItem->published_url,
                                'picName' => (string) ($dbItem->pic_name ?: 'Tim HUMAS'),
                                'checklist' => $isLive
                                    ? []
                                    : ($dbChecklists[$synId] ?? self::defaultChecklistForPlatform((string) $dbItem->platform)),
                                'metrics' => ($isLive && $hasApiMetrics) ? [
                                    'reach' => $effectiveReach,
                                    'impressions' => $effectiveImpressions,
                                    'views' => $effectiveViews,
                                    'likes' => (int) $dbItem->likes,
                                    'comments' => (int) $dbItem->comments_count,
                                    'shares' => (int) $dbItem->shares,
                                    'saves' => $dbItem->saves !== null ? (int) $dbItem->saves : null,
                                    'clicks' => null,
                                    'source' => $dbItem->metrics_synced_at !== null ? 'api' : 'manual',
                                    'recordedAt' => $dbItem->metrics_synced_at?->format('Y-m-d H:i') ?? $schedStr,
                                ] : null,
                            ];
                            $pubIdxByContentItemId[(string) $dbItem->id] = $newPubIdx;
                            if (! empty($dbItem->content_id)) {
                                $pubIdxByCodePlatform[strtolower((string) $dbItem->content_id).'|'.strtolower((string) $dbItem->platform)] = $newPubIdx;
                            }
                        }
                    }
                    unset($dbItems, $resolvedDbItems);
                }
            } catch (\Throwable) {
                // Ignore DB errors during early bootstrap
            }
        }

        $state = [
            'currentUser' => $currentUser,
            'activeRole' => $activeRole,
            'isSuperAdmin' => $authCtx['isSuperAdmin'] ?? false,
            'permissions' => $authCtx['permissions'] ?? [],
            'can' => $authCtx['can'] ?? RbacService::canFlagsForUser(null),
            'personas' => array_values($personas),
            'contentItems' => $contentItems,
            'activities' => $session->get('sparc_v3.activities', []),
            'publications' => $publications,
            'assets' => (function () use ($session) {
                $assets = $session->get('sparc_v3.assets');
                if ($assets === null || (! $session->has('sparc_v3.assets_touched') && empty($assets))) {
                    $assets = self::defaultSeedAssets();
                    $session->put('sparc_v3.assets', $assets);
                }

                return $assets;
            })(),
            'team' => self::loadRealTeam(),
            'settings' => (function () use ($session, $request) {
                $s = $session->get('sparc_v3.settings', []);
                $s['instagram'] = self::resolveOperationalInstagramPayload($request);
                $s['youtube'] = self::resolveYouTubeSettingsPayload($request);
                $aiPayload = self::resolveAiSettingsPayload();
                $s['ai'] = [
                    'has_api_key' => (bool) ($aiPayload['has_api_key'] ?? false),
                    'configured' => (bool) ($aiPayload['has_api_key'] ?? false),
                ];

                return $s;
            })(),
            'notifications' => $session->get('sparc_v3.notifications', []),
        ];

        if ($request->isMethodSafe() && count($contentItems) <= 200) {
            $request->attributes->set($cacheAttrKey, $state);
        }

        return $state;
    }

    /**
     * Normalize legacy and v3 status strings into canonical SPARC v3 workflow statuses.
     */
    public static function normalizeStatus(string $status): string
    {
        return match ($status) {
            'incoming', 'inbox' => 'inbox',
            'todo', 'briefing' => 'briefing',
            'in_progress', 'production' => 'in_progress',
            'review_approval', 'in_review' => 'review_approval',
            'ready_to_publish' => 'ready_to_publish',
            'published' => 'published',
            default => 'inbox',
        };
    }

    /**
     * Resolve `?month=YYYY-MM`; invalid or missing input falls back to the current month.
     */
    private static function resolveRequestedMonth(Request $request): string
    {
        $month = (string) $request->query('month', '');

        return preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month) === 1 ? $month : now()->format('Y-m');
    }

    /**
     * Keep items whose publishDate falls in $month. When $month is the current month, also keep
     * undated items and unpublished items from earlier months (flagged `isCarryOver`).
     *
     * @param  array<int, array<string, mixed>>  $items
     * @return array<int, array<string, mixed>>
     */
    private static function scopeItemsToMonth(array $items, string $month, string $currentMonth): array
    {
        $scoped = [];

        foreach ($items as $item) {
            $itemMonth = substr((string) ($item['publishDate'] ?? ''), 0, 7);
            if ($itemMonth === $month) {
                $scoped[] = $item;

                continue;
            }

            if ($month !== $currentMonth) {
                continue;
            }

            if ($itemMonth === '') {
                $scoped[] = $item;

                continue;
            }

            if ($itemMonth < $month && self::normalizeStatus((string) ($item['status'] ?? '')) !== 'published') {
                $item['isCarryOver'] = true;
                $scoped[] = $item;
            }
        }

        return $scoped;
    }

    /**
     * Role capability map matching SPARC v3 authorization specification.
     *
     * @return array<string, bool>
     */
    public static function permissionsForRole(string $role): array
    {
        return RbacService::canFlagsForRoleSlug($role);
    }

    /**
     * Seeded HUMAS role personas for instant RBAC testing without blocking login screen.
     *
     * @return array<string, array<string, string>>
     */
    public static function rolePersonas(): array
    {
        return [
            'admin' => [
                'id' => 'u-1',
                'name' => 'Test User',
                'username' => 'test',
                'email' => 'test@example.com',
                'role' => 'admin',
                'roleLabel' => 'Administrator',
                'avatar' => 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&auto=format&fit=crop&q=80',
            ],
            'manager' => [
                'id' => 'u-2',
                'name' => 'Bayu Juni Setiawan',
                'username' => 'bayu',
                'email' => 'bayu@alazharpeduli.or.id',
                'role' => 'manager',
                'roleLabel' => 'Kepala HUMAS',
                'avatar' => 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=120&auto=format&fit=crop&q=80',
            ],
            'planner' => [
                'id' => 'u-3',
                'name' => 'Risdawati',
                'username' => 'risda',
                'email' => 'risda@alazharpeduli.or.id',
                'role' => 'planner',
                'roleLabel' => 'Content Planner',
                'avatar' => 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=120&auto=format&fit=crop&q=80',
            ],
            'creator' => [
                'id' => 'u-4',
                'name' => 'Fitri Ana Wulandari',
                'username' => 'ana',
                'email' => 'ana@alazharpeduli.or.id',
                'role' => 'creator',
                'roleLabel' => 'Creator / Designer',
                'avatar' => 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=120&auto=format&fit=crop&q=80',
            ],
            'viewer' => [
                'id' => 'u-6',
                'name' => 'Nadhilah Amalia Sifa',
                'username' => 'nadhila',
                'email' => 'nadhila@alazharpeduli.or.id',
                'role' => 'viewer',
                'roleLabel' => 'Viewer Pimpinan',
                'avatar' => 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=120&auto=format&fit=crop&q=80',
            ],
        ];
    }

    /**
     * Render Operational HUMAS Dashboard (`GET /` and `GET /dashboard`).
     */
    public function dashboard(Request $request): Response
    {
        $state = self::hydrateWorkspace($request, ['liteRelations' => true, 'publishedLimit' => 120]);
        /** @var array<int, array<string, mixed>> $publications */
        $publications = $state['publications'];

        return Inertia::render('Dashboard/Index', [
            'today' => now()->toDateString(),
            'contentItems' => $state['contentItems'],
            'activities' => $state['activities'],
            'publications' => $publications,
            'team' => $state['team'],
            'settings' => [
                'monthlyContentTarget' => (int) ($state['settings']['monthlyContentTarget'] ?? 24),
                'workingHoursStart' => (string) ($state['settings']['workingHoursStart'] ?? '08:00'),
                'workingHoursEnd' => (string) ($state['settings']['workingHoursEnd'] ?? '17:00'),
                'pollingIntervalSeconds' => (int) ($state['settings']['pollingIntervalSeconds'] ?? 30),
                'ai' => $state['settings']['ai'] ?? ['has_api_key' => false, 'configured' => false],
                'instagram' => self::resolveLightweightInstagramStatus($request),
                'youtube' => self::resolveLightweightYouTubeStatus($request),
            ],
            'incomingTickets' => self::defaultIncomingTickets($request),
            'performanceTrend' => self::buildPerformanceTrendFromDb($request->hasSession() ? $request->session()->get('sparc_v3.publications', []) : []),
            'dashboardStats' => self::buildDashboardStatsFromDb($state['contentItems'], $publications),
            'sessionItems' => $request->session()->get('sparc.planner_items', []),
            'itemUpdates' => $request->session()->get('sparc.planner_updates', []),
            'deletedIds' => $request->session()->get('sparc.deleted_planner_ids', []),
        ]);
    }

    /**
     * Compute full-DB aggregate counts and channel reach for Dashboard without loading 10,000+ rows.
     *
     * @param  array<int, array<string, mixed>>  $contentItems
     * @param  array<int, array<string, mixed>>  $publications
     * @return array<string, mixed>
     */
    public static function buildDashboardStatsFromDb(array $contentItems, array $publications): array
    {
        $todayStr = now()->toDateString();
        $monthStart = now()->format('Y-m-01');
        $nextMonthStart = now()->addMonthNoOverflow()->format('Y-m-01');

        $statusCounts = [
            'inbox' => 0,
            'briefing' => 0,
            'in_progress' => 0,
            'review_approval' => 0,
            'ready_to_publish' => 0,
            'published' => 0,
        ];
        $channelMap = [
            'instagram' => ['posts' => 0, 'reach' => 0],
            'youtube' => ['posts' => 0, 'reach' => 0],
            'tiktok' => ['posts' => 0, 'reach' => 0],
            'website' => ['posts' => 0, 'reach' => 0],
            'facebook' => ['posts' => 0, 'reach' => 0],
            'whatsapp' => ['posts' => 0, 'reach' => 0],
        ];
        $overdueCount = 0;
        $monthlyPublishedCount = 0;

        if (Schema::hasTable('content_items')) {
            $rows = ContentItem::query()
                ->selectRaw('
                    status,
                    LOWER(platform) as plat,
                    COUNT(*) as cnt,
                    COALESCE(SUM(reach), 0) as reach_sum,
                    SUM(CASE WHEN status != ? AND production_deadline IS NOT NULL AND production_deadline < ? THEN 1 ELSE 0 END) as overdue_cnt,
                    SUM(CASE WHEN status = ? AND publish_date >= ? AND publish_date < ? THEN 1 ELSE 0 END) as month_pub_cnt
                ', ['published', $todayStr, 'published', $monthStart, $nextMonthStart])
                ->groupBy(['status', DB::raw('LOWER(platform)')])
                ->toBase()
                ->get();

            foreach ($rows as $r) {
                $st = self::normalizeStatus((string) ($r->status ?? 'inbox'));
                $statusCounts[$st] = ($statusCounts[$st] ?? 0) + (int) $r->cnt;

                $plat = (string) ($r->plat ?? 'other');
                if (! isset($channelMap[$plat])) {
                    $channelMap[$plat] = ['posts' => 0, 'reach' => 0];
                }
                $channelMap[$plat]['posts'] += (int) $r->cnt;
                $channelMap[$plat]['reach'] += (int) ($r->reach_sum ?? 0);

                $overdueCount += (int) ($r->overdue_cnt ?? 0);
                $monthlyPublishedCount += (int) ($r->month_pub_cnt ?? 0);
            }
        }
        // Include session-only items (non-numeric IDs like `p-*`, `ci-*`) so test/session flows stay accurate
        foreach ($contentItems as $item) {
            $id = (string) ($item['id'] ?? '');
            if ($id === '' || ctype_digit($id)) {
                continue;
            }
            $st = self::normalizeStatus((string) ($item['status'] ?? 'inbox'));
            $statusCounts[$st] = ($statusCounts[$st] ?? 0) + 1;
            $plat = strtolower((string) ($item['platform'] ?? 'instagram'));
            if (! isset($channelMap[$plat])) {
                $channelMap[$plat] = ['posts' => 0, 'reach' => 0];
            }
            $channelMap[$plat]['posts'] += 1;
            $pubDate = substr((string) ($item['publishDate'] ?? ''), 0, 10);
            if ($st === 'published' && $pubDate >= $monthStart && $pubDate < $nextMonthStart) {
                $monthlyPublishedCount += 1;
            }
            $deadline = substr((string) ($item['productionDeadline'] ?? ''), 0, 10);
            if ($st !== 'published' && $deadline !== '' && $deadline < $todayStr) {
                $overdueCount += 1;
            }
        }

        foreach ($publications as $pub) {
            $id = (string) ($pub['id'] ?? '');
            if (str_starts_with($id, 'pub-db-')) {
                continue;
            }
            $plat = strtolower((string) ($pub['platform'] ?? 'instagram'));
            if (! isset($channelMap[$plat])) {
                $channelMap[$plat] = ['posts' => 0, 'reach' => 0];
            }
            $channelMap[$plat]['reach'] += (int) ($pub['metrics']['reach'] ?? 0);
        }

        return [
            'statusCounts' => $statusCounts,
            'channels' => $channelMap,
            'overdueCount' => $overdueCount,
            'monthlyPublishedCount' => $monthlyPublishedCount,
            'totalItems' => array_sum($statusCounts),
        ];
    }

    /**
     * Synchronized HALO APU incoming tickets shared between Incoming module and Dashboard.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function defaultIncomingTickets(Request $request): array
    {
        if ($request->isMethodSafe() && $request->attributes->has('_sparc_incoming_tickets')) {
            /** @var array<int, array<string, mixed>> $cachedTickets */
            $cachedTickets = $request->attributes->get('_sparc_incoming_tickets');

            return $cachedTickets;
        }

        if (! Schema::hasTable('haloapu_tickets')) {
            return [];
        }

        /** @var array<string, string> $overrides */
        $overrides = $request->hasSession() ? $request->session()->get('sparc.ticket_overrides', []) : [];

        $tickets = HaloApuTicket::orderBy('id')
            ->limit(50)
            ->get()
            ->map(function (HaloApuTicket $t) use ($overrides): array {
                $id = (string) $t->id;
                $statusOverride = $overrides[$id] ?? ($overrides[$t->haloapu_ticket_id] ?? null);

                return [
                    'id' => $id,
                    'haloapuTicketId' => $t->haloapu_ticket_id,
                    'sourceType' => $t->source_type,
                    'title' => $t->title,
                    'brief' => $t->brief ?? '',
                    'requesterName' => $t->requester_name,
                    'requesterUnit' => $t->requester_unit ?? '',
                    'requesterAvatar' => (function () use ($t) {
                        $avatar = (string) ($t->requester_avatar ?? '');
                        if (! empty($avatar)) {
                            if (! str_starts_with($avatar, 'http')) {
                                $conn = HaloApuConnection::current();
                                $haloBase = rtrim((string) ($conn->base_url ?: 'http://127.0.0.1:8001'), '/');

                                return $haloBase.'/'.ltrim($avatar, '/');
                            }
                            if (str_contains($avatar, ':8000/storage/avatars/')) {
                                return str_replace(':8000/storage/avatars/', ':8001/storage/avatars/', $avatar);
                            }

                            return $avatar;
                        }

                        return 'https://ui-avatars.com/api/?name='.urlencode($t->requester_name ?: 'HaloAPU').'&background=1546D8&color=fff&size=128&bold=true';
                    })(),
                    'targetDate' => $t->target_date?->toDateString() ?? '',
                    'haloapuStatus' => $statusOverride ?: $t->haloapu_status,
                    'syncStatus' => $statusOverride ? 'converted' : $t->sync_status,
                    'revisionCount' => (int) $t->revision_count,
                    'isResultAccepted' => (bool) $t->is_result_accepted,
                    'isSlaBreached' => (bool) $t->is_sla_breached,
                    'slaResponseDeadline' => $t->sla_response_deadline?->toIso8601String(),
                    'slaResolutionDeadline' => $t->sla_resolution_deadline?->toIso8601String(),
                    'createdAt' => $t->haloapu_created_at ? $t->haloapu_created_at->format('d M Y, H:i').' WIB' : '',
                    'formSnapshot' => (array) ($t->form_snapshot ?? []),
                    'attachments' => collect($t->attachments_payload ?? [])->map(fn ($a): array => [
                        'id' => isset($a['id']) ? (string) $a['id'] : null,
                        'fileName' => (string) ($a['fileName'] ?? 'Lampiran'),
                        'url' => (string) ($a['url'] ?? ''),
                        'fileSize' => isset($a['fileSize']) ? (string) $a['fileSize'] : null,
                    ])->all(),
                    'logs' => collect($t->logs_payload ?? [])->map(fn ($l): array => [
                        'id' => (string) ($l['id'] ?? Str::uuid()->toString()),
                        'aksi' => (string) ($l['aksi'] ?? 'update'),
                        'actor' => (string) ($l['actor'] ?? 'Sistem'),
                        'catatan' => (string) ($l['catatan'] ?? ''),
                        'timestamp' => (string) ($l['timestamp'] ?? ''),
                    ])->all(),
                ];
            })
            ->all();

        if ($request->isMethodSafe()) {
            $request->attributes->set('_sparc_incoming_tickets', $tickets);
        }

        return $tickets;
    }

    /**
     * Build 6-month Reach vs Interaction trend series, dynamically incorporating live October publications.
     *
     * @param  array<int, array<string, mixed>>  $publications
     * @return array<int, array{key: string, label: string, fullLabel: string, reach: int, interactions: int, byPlatform: array<string, array{reach: int, interactions: int}>}>
     */
    public static function buildPerformanceTrend(array $publications): array
    {
        $shortLabels = [
            1 => 'Jan', 2 => 'Feb', 3 => 'Mar', 4 => 'Apr', 5 => 'Mei', 6 => 'Jun',
            7 => 'Jul', 8 => 'Agu', 9 => 'Sep', 10 => 'Okt', 11 => 'Nov', 12 => 'Des',
        ];
        $fullLabels = [
            1 => 'Januari', 2 => 'Februari', 3 => 'Maret', 4 => 'April', 5 => 'Mei', 6 => 'Juni',
            7 => 'Juli', 8 => 'Agustus', 9 => 'September', 10 => 'Oktober', 11 => 'November', 12 => 'Desember',
        ];

        // Trailing 6 months ending at current operational month
        $referenceDate = Carbon::parse(self::TODAY);
        if (now()->gt($referenceDate)) {
            $referenceDate = now();
        }

        $historical = [];
        $byKey = [];

        for ($i = 5; $i >= 0; $i--) {
            $d = $referenceDate->copy()->subMonths($i);
            $mNum = (int) $d->format('n');
            $y = $d->format('Y');
            $key = $d->format('Y-m');

            $historical[] = [
                'key' => $key,
                'label' => $shortLabels[$mNum] ?? $d->format('M'),
                'fullLabel' => ($fullLabels[$mNum] ?? $d->format('F')).' '.$y,
                'byPlatform' => [
                    'instagram' => ['reach' => 0, 'interactions' => 0],
                    'youtube' => ['reach' => 0, 'interactions' => 0],
                    'tiktok' => ['reach' => 0, 'interactions' => 0],
                    'website' => ['reach' => 0, 'interactions' => 0],
                    'facebook' => ['reach' => 0, 'interactions' => 0],
                ],
            ];
            $byKey[$key] = count($historical) - 1;
        }

        // Dynamically add live publication metrics into their respective month bucket
        foreach ($publications as $pub) {
            $metrics = $pub['metrics'] ?? null;
            if (! is_array($metrics)) {
                continue;
            }
            $date = (string) ($pub['publishedActualAt'] ?? $pub['scheduledAt'] ?? '');
            $monthKey = strlen($date) >= 7 ? substr($date, 0, 7) : '';
            if (! isset($byKey[$monthKey])) {
                continue;
            }
            $targetIdx = $byKey[$monthKey];

            $platform = (string) ($pub['platform'] ?? 'other');
            if (! isset($historical[$targetIdx]['byPlatform'][$platform])) {
                $historical[$targetIdx]['byPlatform'][$platform] = ['reach' => 0, 'interactions' => 0];
            }
            $historical[$targetIdx]['byPlatform'][$platform]['reach'] += (int) ($metrics['reach'] ?? 0);
            $historical[$targetIdx]['byPlatform'][$platform]['interactions'] +=
                (int) ($metrics['likes'] ?? 0) +
                (int) ($metrics['comments'] ?? 0) +
                (int) ($metrics['shares'] ?? 0) +
                (int) ($metrics['saves'] ?? 0) +
                (int) ($metrics['clicks'] ?? 0);
        }

        return array_map(function (array $row): array {
            $reach = 0;
            $interactions = 0;
            foreach ($row['byPlatform'] as $pStats) {
                $reach += $pStats['reach'];
                $interactions += $pStats['interactions'];
            }

            return [
                'key' => $row['key'],
                'label' => $row['label'],
                'fullLabel' => $row['fullLabel'],
                'reach' => $reach,
                'interactions' => $interactions,
                'byPlatform' => $row['byPlatform'],
            ];
        }, $historical);
    }

    /**
     * Build trailing 6-month performance trend directly from SQL aggregates + session publications (independent of publishedLimit).
     *
     * @param  array<int, array<string, mixed>>  $sessionPublications
     * @return array<int, array<string, mixed>>
     */
    public static function buildPerformanceTrendFromDb(array $sessionPublications): array
    {
        $referenceDate = Carbon::parse(self::TODAY);
        if (now()->gt($referenceDate)) {
            $referenceDate = now();
        }
        $sixMonthsStart = $referenceDate->copy()->subMonths(5)->startOfMonth()->toDateString();

        $aggregatedPubs = $sessionPublications;
        if (Schema::hasTable('content_items')) {
            $rows = ContentItem::query()
                ->select(['platform', 'publish_date', 'reach', 'views', 'likes', 'comments_count', 'shares', 'saves'])
                ->where('status', 'published')
                ->whereNotNull('publish_date')
                ->where('publish_date', '>=', $sixMonthsStart)
                ->toBase()
                ->get();

            foreach ($rows as $row) {
                $reach = $row->reach !== null ? (int) $row->reach : ((int) $row->views > 0 ? (int) $row->views : 0);
                $aggregatedPubs[] = [
                    'platform' => (string) $row->platform,
                    'publishedActualAt' => substr((string) $row->publish_date, 0, 10),
                    'metrics' => [
                        'reach' => $reach,
                        'likes' => (int) ($row->likes ?? 0),
                        'comments' => (int) ($row->comments_count ?? 0),
                        'shares' => (int) ($row->shares ?? 0),
                        'saves' => (int) ($row->saves ?? 0),
                        'clicks' => 0,
                    ],
                ];
            }
        }

        return self::buildPerformanceTrend($aggregatedPubs);
    }

    /**
     * Build team workload directly from active (`status != 'published'`) DB items without hydrating thousands of published posts.
     *
     * @param  array<int, array<string, mixed>>  $team
     * @return array<int, array<string, mixed>>
     */
    public static function buildRealTeamWorkloadFromDb(array $team): array
    {
        if (! Schema::hasTable('content_items')) {
            return self::buildRealTeamWorkload($team, []);
        }

        $activeRows = ContentItem::query()
            ->select(['pic_name', 'created_by', 'status', 'production_deadline', 'publish_date'])
            ->where('status', '!=', 'published')
            ->toBase()
            ->get();

        $mapped = [];
        foreach ($activeRows as $row) {
            $mapped[] = [
                'picName' => (string) ($row->pic_name ?? ''),
                'createdBy' => $row->created_by ? (string) $row->created_by : '',
                'status' => (string) $row->status,
                'productionDeadline' => $row->production_deadline ? substr((string) $row->production_deadline, 0, 10) : '',
                'publishDate' => $row->publish_date ? substr((string) $row->publish_date, 0, 10) : '',
            ];
        }

        return self::buildRealTeamWorkload($team, $mapped);
    }

    /**
     * Sort planner items so explicitly ordered cards (`kanbanOrder`) appear first ascending,
     * followed by unordered cards sorted by `publishDate` ascending, then `id` ascending.
     *
     * @param  array<int, array<string, mixed>>  $items
     */
    private static function sortContentItemsForPlanner(array &$items): void
    {
        usort($items, static function (array $a, array $b): int {
            $orderA = $a['kanbanOrder'] ?? null;
            $orderB = $b['kanbanOrder'] ?? null;

            $hasOrderA = $orderA !== null;
            $hasOrderB = $orderB !== null;

            if ($hasOrderA !== $hasOrderB) {
                return $hasOrderA ? -1 : 1;
            }

            if ($hasOrderA && $hasOrderB) {
                $orderCmp = (int) $orderA <=> (int) $orderB;
                if ($orderCmp !== 0) {
                    return $orderCmp;
                }
            }

            $dateCmp = strcmp((string) ($a['publishDate'] ?? ''), (string) ($b['publishDate'] ?? ''));
            if ($dateCmp !== 0) {
                return $dateCmp;
            }

            $idA = (string) ($a['id'] ?? '');
            $idB = (string) ($b['id'] ?? '');
            if (ctype_digit($idA) && ctype_digit($idB)) {
                return (int) $idA <=> (int) $idB;
            }

            return strcmp($idA, $idB);
        });
    }

    /**
     * Render SPARC v3 Content Plan database table (`GET /content`).
     */
    public function contentPlan(Request $request): Response
    {
        $currentMonth = now()->format('Y-m');
        $month = self::resolveRequestedMonth($request);
        $state = self::hydrateWorkspace($request, [
            'includePublications' => false,
            'month' => $month,
            'currentMonth' => $currentMonth,
        ]);
        $items = $state['contentItems'];
        self::sortContentItemsForPlanner($items);
        $items = self::scopeItemsToMonth($items, $month, $currentMonth);

        return Inertia::render('Content/Index', [
            'today' => now()->toDateString(),
            'month' => $month,
            'currentMonth' => $currentMonth,
            'contentItems' => $items,
            'team' => $state['team'],
            'filters' => [
                'q' => (string) $request->query('q', ''),
                'platform' => (string) $request->query('platform', 'all'),
                'pillar' => (string) $request->query('pillar', 'all'),
                'status' => (string) $request->query('status', 'all'),
                'priority' => (string) $request->query('priority', 'all'),
                'pic' => (string) $request->query('pic', 'all'),
                'view' => (string) $request->query('view', 'kanban'),
            ],
        ]);
    }

    /**
     * Render SPARC v3 Production Board 6-column Kanban (`GET /planner`).
     */
    public function productionBoard(Request $request): Response
    {
        $currentMonth = now()->format('Y-m');
        $month = self::resolveRequestedMonth($request);
        $state = self::hydrateWorkspace($request, [
            'includePublications' => false,
            'month' => $month,
            'currentMonth' => $currentMonth,
        ]);
        $items = $state['contentItems'];
        self::sortContentItemsForPlanner($items);
        $items = self::scopeItemsToMonth($items, $month, $currentMonth);

        return Inertia::render('Planner/Index', [
            'today' => now()->toDateString(),
            'month' => $month,
            'currentMonth' => $currentMonth,
            'contentItems' => $items,
            'team' => $state['team'],
            'sessionItems' => $request->session()->get('sparc.planner_items', []),
            'itemUpdates' => $request->session()->get('sparc.planner_updates', []),
            'deletedIds' => $request->session()->get('sparc.deleted_planner_ids', []),
        ]);
    }

    /**
     * Render Operational Multi-Layer Calendar (`GET /calendar`).
     */
    public function calendar(Request $request): Response
    {
        $state = self::hydrateWorkspace($request, ['includeRelations' => false, 'publishedLimit' => 400]);
        $contentItems = $state['contentItems'];
        usort($contentItems, static fn (array $a, array $b): int => strcmp((string) ($a['publishDate'] ?? ''), (string) ($b['publishDate'] ?? '')));

        $igSchedules = [];
        if (Schema::hasTable('instagram_schedules')) {
            $igSchedules = InstagramSchedule::with('contentItem')
                ->orderByDesc('scheduled_at')
                ->limit(100)
                ->get()
                ->map(fn (InstagramSchedule $s): array => [
                    'id' => (string) $s->id,
                    'publicationSlotId' => $s->publication_slot_id,
                    'contentItemId' => $s->content_item_id ? (string) $s->content_item_id : null,
                    'contentCode' => $s->contentItem?->content_id,
                    'contentTitle' => $s->contentItem?->title,
                    'mediaType' => $s->media_type,
                    'publishMode' => $s->publish_mode,
                    'status' => $s->status,
                    'scheduledAt' => $s->scheduled_at?->format('Y-m-d H:i'),
                    'publishedAt' => $s->published_at?->format('Y-m-d H:i'),
                    'permalink' => $s->permalink,
                    'errorMessage' => $s->error_message,
                ])
                ->values()
                ->all();
        }

        return Inertia::render('Calendar/Index', [
            'today' => now()->toDateString(),
            'contentItems' => $contentItems,
            'activities' => $state['activities'],
            'publications' => $state['publications'],
            'igSchedules' => $igSchedules,
            'instagramSettings' => self::resolveLightweightInstagramStatus($request),
            'sessionEvents' => $request->session()->get('sparc.calendar_events', []),
        ]);
    }

    /**
     * Render Publishing & Optimization queue (`GET /publishing`).
     */
    public function publishing(Request $request): Response
    {
        $state = self::hydrateWorkspace($request, ['includeRelations' => false, 'publishedLimit' => 60]);
        $igSchedules = [];
        $ytSchedules = [];

        if (Schema::hasTable('instagram_schedules')) {
            $igSchedules = InstagramSchedule::with('contentItem')
                ->orderByDesc('created_at')
                ->limit(40)
                ->get()
                ->map(fn (InstagramSchedule $s): array => [
                    'id' => (string) $s->id,
                    'publicationSlotId' => $s->publication_slot_id,
                    'contentItemId' => $s->content_item_id ? (string) $s->content_item_id : null,
                    'contentCode' => $s->contentItem?->content_id,
                    'contentTitle' => $s->contentItem?->title,
                    'mediaType' => $s->media_type,
                    'publishMode' => $s->publish_mode,
                    'status' => $s->status,
                    'scheduledAt' => $s->scheduled_at?->format('Y-m-d H:i'),
                    'publishedAt' => $s->published_at?->format('Y-m-d H:i'),
                    'permalink' => $s->permalink,
                    'errorMessage' => $s->error_message,
                ])
                ->values()
                ->all();
        }

        if (Schema::hasTable('youtube_schedules')) {
            $ytSchedules = YouTubeSchedule::with('contentItem')
                ->orderByDesc('created_at')
                ->limit(40)
                ->get()
                ->map(fn (YouTubeSchedule $s): array => [
                    'id' => (string) $s->id,
                    'publicationSlotId' => $s->publication_slot_id,
                    'contentItemId' => $s->content_item_id ? (string) $s->content_item_id : null,
                    'contentCode' => $s->contentItem?->content_id,
                    'contentTitle' => $s->contentItem?->title,
                    'videoType' => $s->video_type,
                    'title' => $s->title,
                    'privacyStatus' => $s->privacy_status,
                    'publishMode' => $s->publish_mode,
                    'status' => $s->status,
                    'scheduledAt' => $s->scheduled_at?->format('Y-m-d H:i'),
                    'publishedAt' => $s->published_at?->format('Y-m-d H:i'),
                    'ytVideoId' => $s->yt_video_id,
                    'permalink' => $s->permalink,
                    'errorMessage' => $s->error_message,
                ])
                ->values()
                ->all();
        }

        $sampleHost = strtolower((string) parse_url((string) Storage::disk('public')->url('probe.jpg'), PHP_URL_HOST));
        $isLocalStorage = in_array($sampleHost, ['localhost', '127.0.0.1', '::1', '0.0.0.0'], true)
            || str_ends_with($sampleHost, '.test')
            || str_ends_with($sampleHost, '.local');

        return Inertia::render('Publishing/Index', [
            'today' => now()->toDateString(),
            'contentItems' => $state['contentItems'],
            'publications' => $state['publications'],
            'igSchedules' => $igSchedules,
            'ytSchedules' => $ytSchedules,
            'isLocalStorage' => $isLocalStorage,
            'instagramSettings' => $state['settings']['instagram'] ?? [],
            'youtubeSettings' => $state['settings']['youtube'] ?? self::resolveYouTubeSettingsPayload($request),
        ]);
    }

    /**
     * Render 3-Layer Performance Report (`GET /report`).
     */
    public function report(Request $request): Response
    {
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');
        $platformFilter = trim((string) $request->query('platform', 'all')) ?: 'all';
        $formatFilter = trim((string) $request->query('format', 'all')) ?: 'all';
        $cleanDateFrom = is_string($dateFrom) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom) === 1 ? $dateFrom : null;
        $cleanDateTo = is_string($dateTo) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo) === 1 ? $dateTo : null;

        $state = self::hydrateWorkspace($request, [
            'includeRelations' => false,
            'publishedLimit' => 500,
            'dateFrom' => $cleanDateFrom,
            'dateTo' => $cleanDateTo,
            'platformFilter' => $platformFilter,
            'formatFilter' => $formatFilter,
        ]);

        return Inertia::render('Report/Index', [
            'today' => now()->toDateString(),
            'contentItems' => $state['contentItems'],
            'publications' => $state['publications'],
            'team' => self::buildRealTeamWorkloadFromDb($state['team']),
            'instagramSettings' => $state['settings']['instagram'] ?? [],
            'archiveSyncState' => self::buildInstagramArchiveSyncState(),
            'youtubeSettings' => $state['settings']['youtube'] ?? self::resolveYouTubeSettingsPayload($request),
            'youtubeVideos' => self::queryYouTubeReportVideos($cleanDateFrom, $cleanDateTo),
            'youtubeArchiveSyncState' => self::buildYouTubeArchiveSyncState(),
            'reportSummary' => self::buildReportSummaryFromDb(
                $cleanDateFrom,
                $cleanDateTo,
                $platformFilter,
                $formatFilter,
                $state['publications'],
                $state['contentItems']
            ),
            'filters' => [
                'platform' => $platformFilter,
                'format' => $formatFilter,
                'date_from' => $cleanDateFrom ?? '',
                'date_to' => $cleanDateTo ?? '',
            ],
        ]);
    }

    /**
     * Load all YouTube videos/Shorts for `/report` and Excel export without mixed-platform 500-row truncation.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function queryYouTubeReportVideos(?string $dateFrom = null, ?string $dateTo = null): array
    {
        if (! Schema::hasTable('content_items')) {
            return [];
        }

        $query = ContentItem::query()
            ->whereRaw('LOWER(platform) = ?', ['youtube'])
            ->select([
                'id', 'content_id', 'title', 'status', 'priority', 'platform', 'format', 'pillar',
                'pic_name', 'production_deadline', 'publish_date', 'publish_time', 'published_url',
                'external_id', 'external_thumbnail_url', 'duration_seconds', 'watch_time_seconds',
                'avg_view_duration_seconds', 'subscribers_gained', 'views', 'likes', 'comments_count',
                'shares', 'metrics_synced_at',
            ]);

        if ($dateFrom !== null && $dateFrom !== '') {
            $query->where('publish_date', '>=', $dateFrom);
        }
        if ($dateTo !== null && $dateTo !== '') {
            $query->where('publish_date', '<=', $dateTo);
        }

        $rows = $query
            ->orderByDesc('publish_date')
            ->orderByDesc('id')
            ->limit(2500)
            ->toBase()
            ->get();

        $videos = [];
        foreach ($rows as $row) {
            $pubDate = $row->publish_date ? substr((string) $row->publish_date, 0, 10) : '';
            $entry = [
                'id' => (string) $row->id,
                'contentId' => (string) ($row->content_id ?? ''),
                'title' => (string) $row->title,
                'status' => (string) $row->status,
                'priority' => (string) ($row->priority ?? 'normal'),
                'platform' => 'youtube',
                'format' => (string) ($row->format ?? 'video_long'),
                'pillar' => (string) ($row->pillar ?? 'edukasi'),
                'picName' => (string) ($row->pic_name ?? 'Tim HUMAS'),
                'picAvatar' => '',
                'productionDeadline' => $row->production_deadline ? substr((string) $row->production_deadline, 0, 10) : $pubDate,
                'publishDate' => $pubDate,
                'views' => (int) ($row->views ?? 0),
                'likes' => (int) ($row->likes ?? 0),
                'commentsCount' => (int) ($row->comments_count ?? 0),
                'shares' => (int) ($row->shares ?? 0),
                'hasFullDetail' => false,
            ];
            if ($row->publish_time) {
                $entry['publishTime'] = $row->publish_time;
            }
            if ($row->published_url) {
                $entry['publishedUrl'] = $row->published_url;
            }
            if ($row->external_id) {
                $entry['externalId'] = $row->external_id;
            }
            if ($row->external_thumbnail_url) {
                $entry['externalThumbnailUrl'] = $row->external_thumbnail_url;
            }
            if ($row->duration_seconds !== null) {
                $entry['durationSeconds'] = (int) $row->duration_seconds;
            }
            if ($row->watch_time_seconds !== null) {
                $entry['watchTimeSeconds'] = (int) $row->watch_time_seconds;
            }
            if ($row->avg_view_duration_seconds !== null) {
                $entry['avgViewDurationSeconds'] = (float) $row->avg_view_duration_seconds;
            }
            if ($row->subscribers_gained !== null) {
                $entry['subscribersGained'] = (int) $row->subscribers_gained;
            }
            if ($row->metrics_synced_at) {
                $entry['metricsSyncedAt'] = (string) $row->metrics_synced_at;
            }
            $videos[] = $entry;
        }

        return $videos;
    }

    /**
     * Compute full-DB SQL aggregates for Performance Report so KPIs, Channel Breakdown, and Operational stats never truncate at publishedLimit.
     *
     * @param  array<int, array<string, mixed>>  $publications
     * @param  array<int, array<string, mixed>>  $contentItems
     * @return array<string, mixed>
     */
    public static function buildReportSummaryFromDb(
        ?string $dateFrom,
        ?string $dateTo,
        string $platformFilter,
        string $formatFilter,
        array $publications,
        array $contentItems
    ): array {
        $todayStr = now()->toDateString();
        $formatGroups = [
            'reels' => ['reels', 'reels_shorts', 'video_reels', 'video_short', 'video', 'video_long', 'shorts'],
            'carousel' => ['carousel', 'carousel_feed'],
            'feed' => ['feed', 'single', 'single_image', 'single_feed'],
        ];

        $totalSlots = 0;
        $measuredCount = 0;
        $totalReach = 0;
        $totalViews = 0;
        $totalInteractions = 0;
        $totalErDenominator = 0;
        $interactionsBreakdown = [
            'likes' => 0,
            'comments' => 0,
            'shares' => 0,
            'saves' => 0,
        ];
        $channelMap = [];
        $formatMap = [];
        $timelineMap = [];

        $formatLabels = [
            'reels' => 'Reels / Video',
            'carousel' => 'Carousel',
            'feed' => 'Single Feed',
            'other' => 'Lainnya',
        ];
        $resolveCanonicalFormat = static function (string $rawFormat) use ($formatGroups): string {
            $normalized = strtolower(trim($rawFormat));
            foreach ($formatGroups as $canonical => $aliases) {
                if (in_array($normalized, $aliases, true)) {
                    return $canonical;
                }
            }

            return 'other';
        };
        $accumulateBucket = static function (
            array &$bucketMap,
            string $key,
            array $baseMeta,
            int $posts,
            int $measured,
            int $reach,
            int $views,
            int $interactions
        ): void {
            if (! isset($bucketMap[$key])) {
                $bucketMap[$key] = array_merge($baseMeta, [
                    'posts' => 0,
                    'measuredPosts' => 0,
                    'reach' => 0,
                    'views' => 0,
                    'interactions' => 0,
                ]);
            }

            $bucketMap[$key]['posts'] += $posts;
            $bucketMap[$key]['measuredPosts'] += $measured;
            $bucketMap[$key]['reach'] += $reach;
            $bucketMap[$key]['views'] += $views;
            $bucketMap[$key]['interactions'] += $interactions;
        };

        $byStage = [
            'inbox' => 0,
            'briefing' => 0,
            'in_progress' => 0,
            'review_approval' => 0,
            'ready_to_publish' => 0,
            'published' => 0,
        ];
        $pillars = [];
        $overdueCount = 0;
        $totalItems = 0;

        if (Schema::hasTable('content_items')) {
            $pubBase = ContentItem::query()->whereIn('status', ['ready_to_publish', 'published']);
            if ($dateFrom !== null) {
                $pubBase->where('publish_date', '>=', $dateFrom);
            }
            if ($dateTo !== null) {
                $pubBase->where('publish_date', '<=', $dateTo);
            }
            if ($platformFilter !== 'all' && $platformFilter !== '') {
                $pubBase->whereRaw('LOWER(platform) = ?', [strtolower($platformFilter)]);
            }
            if (isset($formatGroups[$formatFilter])) {
                $pubBase->whereIn(DB::raw('LOWER(format)'), $formatGroups[$formatFilter]);
            }

            $measuredCond = "(reach IS NOT NULL OR (LOWER(platform) = 'youtube' AND (metrics_synced_at IS NOT NULL OR COALESCE(views, 0) > 0)))";
            $metricSelectSql = "
                COUNT(*) as cnt,
                SUM(CASE WHEN status = ? AND {$measuredCond} THEN 1 ELSE 0 END) as measured_cnt,
                COALESCE(SUM(CASE WHEN status = ? AND reach IS NOT NULL THEN reach ELSE 0 END), 0) as sum_reach,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN COALESCE(views, 0) ELSE 0 END), 0) as sum_views,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN (COALESCE(likes, 0) + COALESCE(comments_count, 0) + COALESCE(shares, 0) + COALESCE(saves, 0)) ELSE 0 END), 0) as sum_interactions
            ";
            $publishedBindings = ['published', 'published', 'published', 'published'];

            $kpiRow = (clone $pubBase)->selectRaw("
                COUNT(*) as total_slots,
                SUM(CASE WHEN status = ? AND {$measuredCond} THEN 1 ELSE 0 END) as measured_cnt,
                COALESCE(SUM(CASE WHEN status = ? AND reach IS NOT NULL THEN reach ELSE 0 END), 0) as sum_reach,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN COALESCE(views, 0) ELSE 0 END), 0) as sum_views,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN COALESCE(likes, 0) ELSE 0 END), 0) as sum_likes,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN COALESCE(comments_count, 0) ELSE 0 END), 0) as sum_comments,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN COALESCE(shares, 0) ELSE 0 END), 0) as sum_shares,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN COALESCE(saves, 0) ELSE 0 END), 0) as sum_saves,
                COALESCE(SUM(CASE WHEN status = ? AND {$measuredCond} THEN (COALESCE(likes, 0) + COALESCE(comments_count, 0) + COALESCE(shares, 0) + COALESCE(saves, 0)) ELSE 0 END), 0) as sum_interactions,
                COALESCE(SUM(CASE WHEN status = ? AND COALESCE(reach, 0) > 0 THEN reach WHEN status = ? AND LOWER(platform) = 'youtube' AND COALESCE(views, 0) > 0 THEN views ELSE 0 END), 0) as sum_er_denom
            ", array_fill(0, 10, 'published'))->toBase()->first();

            $totalSlots = (int) ($kpiRow->total_slots ?? 0);
            $measuredCount = (int) ($kpiRow->measured_cnt ?? 0);
            $totalReach = (int) ($kpiRow->sum_reach ?? 0);
            $totalViews = (int) ($kpiRow->sum_views ?? 0);
            $totalInteractions = (int) ($kpiRow->sum_interactions ?? 0);
            $totalErDenominator = (int) ($kpiRow->sum_er_denom ?? 0);
            $interactionsBreakdown = [
                'likes' => (int) ($kpiRow->sum_likes ?? 0),
                'comments' => (int) ($kpiRow->sum_comments ?? 0),
                'shares' => (int) ($kpiRow->sum_shares ?? 0),
                'saves' => (int) ($kpiRow->sum_saves ?? 0),
            ];

            $chanRows = (clone $pubBase)
                ->selectRaw("LOWER(platform) as plat, {$metricSelectSql}", $publishedBindings)
                ->groupBy(DB::raw('LOWER(platform)'))
                ->toBase()
                ->get();
            foreach ($chanRows as $cr) {
                $plat = (string) ($cr->plat ?: 'instagram');
                $accumulateBucket(
                    $channelMap,
                    $plat,
                    ['platform' => $plat],
                    (int) $cr->cnt,
                    (int) ($cr->measured_cnt ?? 0),
                    (int) ($cr->sum_reach ?? 0),
                    (int) ($cr->sum_views ?? 0),
                    (int) ($cr->sum_interactions ?? 0)
                );
            }

            $fmtRows = (clone $pubBase)
                ->selectRaw("LOWER(format) as fmt, {$metricSelectSql}", $publishedBindings)
                ->groupBy(DB::raw('LOWER(format)'))
                ->toBase()
                ->get();
            foreach ($fmtRows as $fr) {
                $canonical = $resolveCanonicalFormat((string) ($fr->fmt ?? ''));
                $accumulateBucket(
                    $formatMap,
                    $canonical,
                    ['format' => $canonical, 'label' => $formatLabels[$canonical] ?? ucfirst($canonical)],
                    (int) $fr->cnt,
                    (int) ($fr->measured_cnt ?? 0),
                    (int) ($fr->sum_reach ?? 0),
                    (int) ($fr->sum_views ?? 0),
                    (int) ($fr->sum_interactions ?? 0)
                );
            }

            $timeRows = (clone $pubBase)
                ->whereNotNull('publish_date')
                ->selectRaw("publish_date as pub_date, {$metricSelectSql}", $publishedBindings)
                ->groupBy('publish_date')
                ->orderBy('publish_date')
                ->toBase()
                ->get();
            foreach ($timeRows as $tr) {
                $dateKey = substr((string) ($tr->pub_date ?? ''), 0, 10);
                if ($dateKey === '') {
                    continue;
                }
                $accumulateBucket(
                    $timelineMap,
                    $dateKey,
                    ['date' => $dateKey],
                    (int) $tr->cnt,
                    (int) ($tr->measured_cnt ?? 0),
                    (int) ($tr->sum_reach ?? 0),
                    (int) ($tr->sum_views ?? 0),
                    (int) ($tr->sum_interactions ?? 0)
                );
            }

            $stageRows = ContentItem::query()
                ->selectRaw('status, COUNT(*) as cnt')
                ->groupBy('status')
                ->toBase()
                ->get();
            foreach ($stageRows as $sr) {
                $st = self::normalizeStatus((string) ($sr->status ?? 'inbox'));
                $byStage[$st] = ($byStage[$st] ?? 0) + (int) $sr->cnt;
                $totalItems += (int) $sr->cnt;
            }

            $pillarRows = ContentItem::query()
                ->selectRaw('pillar, COUNT(*) as cnt')
                ->groupBy('pillar')
                ->toBase()
                ->get();
            foreach ($pillarRows as $pr) {
                $pKey = (string) ($pr->pillar ?: 'edukasi');
                $pillars[$pKey] = ($pillars[$pKey] ?? 0) + (int) $pr->cnt;
            }

            $overdueCount = ContentItem::query()
                ->where('status', '!=', 'published')
                ->whereNotNull('production_deadline')
                ->where('production_deadline', '<', $todayStr)
                ->count();
        }

        // Merge session-only publications (non `pub-db-*`)
        foreach ($publications as $pub) {
            $id = (string) ($pub['id'] ?? '');
            if (str_starts_with($id, 'pub-db-')) {
                continue;
            }
            $plat = strtolower((string) ($pub['platform'] ?? 'instagram'));
            if ($platformFilter !== 'all' && $plat !== strtolower($platformFilter)) {
                continue;
            }
            $fmt = strtolower((string) ($pub['format'] ?? ''));
            if (isset($formatGroups[$formatFilter]) && ! in_array($fmt, $formatGroups[$formatFilter], true)) {
                continue;
            }
            $pubDate = substr((string) ($pub['publishedActualAt'] ?: ($pub['scheduledAt'] ?? '')), 0, 10);
            if ($dateFrom !== null && ($pubDate === '' || $pubDate < $dateFrom)) {
                continue;
            }
            if ($dateTo !== null && ($pubDate === '' || $pubDate > $dateTo)) {
                continue;
            }

            $totalSlots += 1;
            $m = is_array($pub['metrics'] ?? null) ? $pub['metrics'] : null;
            $isYtSession = $plat === 'youtube';
            $hasMeasured = $m !== null && (
                (isset($m['reach']) && $m['reach'] !== null)
                || ($isYtSession && isset($m['views']) && $m['views'] !== null)
            );
            $pubReach = ($m !== null && isset($m['reach']) && $m['reach'] !== null) ? (int) $m['reach'] : 0;
            $pubViews = $hasMeasured ? (int) ($m['views'] ?? 0) : 0;
            $pubLikes = $hasMeasured ? (int) ($m['likes'] ?? 0) : 0;
            $pubComments = $hasMeasured ? (int) ($m['comments'] ?? 0) : 0;
            $pubShares = $hasMeasured ? (int) ($m['shares'] ?? 0) : 0;
            $pubSaves = $hasMeasured ? (int) ($m['saves'] ?? 0) : 0;
            $pubInteractions = $pubLikes + $pubComments + $pubShares + $pubSaves;

            if ($hasMeasured) {
                $measuredCount += 1;
                $totalReach += $pubReach;
                $totalViews += $pubViews;
                $totalInteractions += $pubInteractions;
                $totalErDenominator += $pubReach > 0 ? $pubReach : ($isYtSession && $pubViews > 0 ? $pubViews : 0);
                $interactionsBreakdown['likes'] += $pubLikes;
                $interactionsBreakdown['comments'] += $pubComments;
                $interactionsBreakdown['shares'] += $pubShares;
                $interactionsBreakdown['saves'] += $pubSaves;
            }

            $accumulateBucket(
                $channelMap,
                $plat,
                ['platform' => $plat],
                1,
                $hasMeasured ? 1 : 0,
                $pubReach,
                $pubViews,
                $pubInteractions
            );

            $canonical = $resolveCanonicalFormat($fmt);
            $accumulateBucket(
                $formatMap,
                $canonical,
                ['format' => $canonical, 'label' => $formatLabels[$canonical] ?? ucfirst($canonical)],
                1,
                $hasMeasured ? 1 : 0,
                $pubReach,
                $pubViews,
                $pubInteractions
            );

            if ($pubDate !== '') {
                $accumulateBucket(
                    $timelineMap,
                    $pubDate,
                    ['date' => $pubDate],
                    1,
                    $hasMeasured ? 1 : 0,
                    $pubReach,
                    $pubViews,
                    $pubInteractions
                );
            }
        }

        // Merge session-only content items for operational counts
        foreach ($contentItems as $item) {
            $id = (string) ($item['id'] ?? '');
            if ($id === '' || ctype_digit($id)) {
                continue;
            }
            $st = self::normalizeStatus((string) ($item['status'] ?? 'inbox'));
            $byStage[$st] = ($byStage[$st] ?? 0) + 1;
            $pKey = (string) ($item['pillar'] ?? 'edukasi');
            $pillars[$pKey] = ($pillars[$pKey] ?? 0) + 1;
            $totalItems += 1;
            $deadline = substr((string) ($item['productionDeadline'] ?? ''), 0, 10);
            if ($st !== 'published' && $deadline !== '' && $deadline < $todayStr) {
                $overdueCount += 1;
            }
        }

        $channelList = array_values($channelMap);
        usort($channelList, static fn (array $a, array $b): int => $b['reach'] <=> $a['reach']);

        $formatList = array_values($formatMap);
        usort($formatList, static fn (array $a, array $b): int => ($b['reach'] <=> $a['reach']) ?: ($b['posts'] <=> $a['posts']));

        ksort($timelineMap);
        $timelineList = array_map(static fn (array $row): array => array_merge($row, [
            'er' => $row['reach'] > 0 ? round(($row['interactions'] / $row['reach']) * 100, 1) : null,
        ]), array_values($timelineMap));

        arsort($pillars);

        return [
            'kpi' => [
                'totalSlots' => $totalSlots,
                'measuredCount' => $measuredCount,
                'unmeasuredCount' => max(0, $totalSlots - $measuredCount),
                'totalReach' => $measuredCount > 0 && ($totalReach > 0 || $platformFilter !== 'youtube') ? $totalReach : null,
                'totalViews' => $measuredCount > 0 ? $totalViews : null,
                'totalInteractions' => $measuredCount > 0 ? $totalInteractions : null,
                'avgEr' => $totalErDenominator > 0 ? round(($totalInteractions / $totalErDenominator) * 100, 1) : null,
            ],
            'channels' => $channelList,
            'interactionsBreakdown' => $interactionsBreakdown,
            'formats' => $formatList,
            'timeline' => $timelineList,
            'operational' => [
                'byStage' => $byStage,
                'pillars' => $pillars,
                'overdueCount' => $overdueCount,
                'totalItems' => $totalItems,
                'onTimeRate' => $totalItems > 0 ? (int) round((($totalItems - $overdueCount) / $totalItems) * 100) : 100,
            ],
        ];
    }

    /**
     * Load real team directory directly from the database `users` table.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function loadRealTeam(): array
    {
        if (! Schema::hasTable('users')) {
            return [];
        }

        RbacService::ensureSeeded();

        $query = User::query()->orderBy('id');
        if (Schema::hasTable('roles') && Schema::hasTable('role_user')) {
            $query->with(['roles:id,slug,name,is_system,is_super_admin,level']);
        }

        return $query->get()->map(function (User $u): array {
            $resolvedRoles = RbacService::resolveUserRoles($u);
            $primary = RbacService::primaryRoleForUser($u);
            $primarySlug = $primary['slug'] ?? (string) ($u->primary_role ?: $u->role ?: 'viewer');
            $roleSlugs = ! empty($resolvedRoles)
                ? array_values(array_map(static fn (array $r): string => $r['slug'], $resolvedRoles))
                : [$primarySlug];

            return [
                'id' => (string) $u->id,
                'name' => $u->name,
                'email' => $u->email,
                'roles' => $roleSlugs,
                'primaryRole' => $primarySlug,
                'roleLabel' => $primary['name'] ?? ucfirst($primarySlug),
                'avatar' => $u->avatar ?: 'https://ui-avatars.com/api/?name='.urlencode($u->name).'&background=1546D8&color=fff&size=128&bold=true',
                'activeTasks' => 0,
                'dueThisWeek' => 0,
                'overdueTasks' => 0,
                'effortHours' => 0,
                'capacityHours' => (int) ($u->capacity_hours ?: 30),
                'status' => RbacService::isUserActive($u) ? 'Aktif' : 'Nonaktif',
            ];
        })->all();
    }

    /**
     * Build real operational team workload dynamically from assigned content items and deadlines.
     *
     * @param  array<int, array<string, mixed>>  $team
     * @param  array<int, array<string, mixed>>  $contentItems
     * @return array<int, array<string, mixed>>
     */
    public static function buildRealTeamWorkload(array $team, array $contentItems): array
    {
        $todayStr = now()->toDateString();
        $nextWeekStr = now()->addDays(7)->toDateString();

        return array_map(function (array $member) use ($contentItems, $todayStr, $nextWeekStr): array {
            $memberName = (string) ($member['name'] ?? '');
            $memberRole = (string) ($member['primaryRole'] ?? '');
            $memberId = (string) ($member['id'] ?? '');

            $assigned = collect($contentItems)->filter(function (array $item) use ($memberName, $memberId): bool {
                $picName = (string) ($item['picName'] ?? '');
                $createdBy = (string) ($item['created_by'] ?? $item['createdBy'] ?? '');

                return ($memberName !== '' && strcasecmp($picName, $memberName) === 0)
                    || ($memberId !== '' && $createdBy === $memberId);
            });

            $activeTasks = $assigned->filter(fn (array $i): bool => ($i['status'] ?? '') !== 'published')->count();

            $dueThisWeek = $assigned->filter(function (array $i) use ($todayStr, $nextWeekStr): bool {
                $deadline = (string) ($i['productionDeadline'] ?? ($i['publishDate'] ?? ''));

                return $deadline !== '' && $deadline >= $todayStr && $deadline <= $nextWeekStr;
            })->count();

            $overdueTasks = $assigned->filter(function (array $i) use ($todayStr): bool {
                $deadline = (string) ($i['productionDeadline'] ?? ($i['publishDate'] ?? ''));

                return ($i['status'] ?? '') !== 'published' && $deadline !== '' && $deadline < $todayStr;
            })->count();

            $capacityHours = (int) ($member['capacityHours'] ?? 30);
            $effortHours = $activeTasks * 5;

            $status = 'Aktif';
            if ($memberRole === 'viewer') {
                $status = 'Pemantau Eksekutif';
            } elseif ($overdueTasks > 0) {
                $status = 'Perlu Perhatian';
            } elseif ($effortHours > $capacityHours) {
                $status = 'Beban Tinggi';
            } elseif ($activeTasks > 0) {
                $status = 'Optimal';
            }

            $avatar = ! empty($member['avatar'])
                ? $member['avatar']
                : 'https://ui-avatars.com/api/?name='.urlencode($memberName).'&background=1546D8&color=fff&size=128&bold=true';

            return array_merge($member, [
                'activeTasks' => $activeTasks,
                'dueThisWeek' => $dueThisWeek,
                'overdueTasks' => $overdueTasks,
                'effortHours' => $effortHours,
                'capacityHours' => $capacityHours,
                'avatar' => $avatar,
                'status' => $status,
            ]);
        }, $team);
    }

    /**
     * Render Visual Asset Catalog (`GET /assets`).
     */
    public function assets(Request $request): Response
    {
        $state = self::hydrateWorkspace($request, ['includePublications' => false, 'includeRelations' => false, 'publishedLimit' => 60]);

        return Inertia::render('Assets/Index', [
            'assets' => $state['assets'],
            'contentItems' => $state['contentItems'],
        ]);
    }

    /**
     * Render Team & Workload Directory (`GET /team`).
     */
    public function team(Request $request): Response
    {
        $state = self::hydrateWorkspace($request, ['includePublications' => false, 'includeRelations' => false, 'publishedLimit' => 0]);

        return Inertia::render('Team/Index', [
            'team' => self::buildRealTeamWorkloadFromDb($state['team']),
            'contentItems' => $state['contentItems'],
            'haloApuStatus' => self::resolveHaloApuSettingsPayload(),
        ]);
    }

    /**
     * Render System Settings & HALO APU Integration (`GET /settings` — Admin only).
     */
    public function settings(Request $request): Response
    {
        $auth = self::resolveAuthContextData($request);
        if (! $auth['can']['manageSettings']) {
            abort(403, 'Hanya Administrator yang memiliki izin membuka Pengaturan Sistem.');
        }

        $settings = $request->hasSession() ? $request->session()->get('sparc_v3.settings', []) : [];
        $settings = array_merge([
            'monthlyContentTarget' => 24,
            'workingHoursStart' => '08:00',
            'workingHoursEnd' => '17:00',
            'pollingIntervalSeconds' => 30,
        ], $settings);
        $settings['instagram'] = self::resolveInstagramSettingsPayload($request);
        $settings['youtube'] = self::resolveYouTubeSettingsPayload($request);
        $settings['haloApu'] = self::resolveHaloApuSettingsPayload();
        $settings['ai'] = self::resolveAiSettingsPayload();
        $settings['accountTheme'] = app(AccountThemeService::class)->profile();

        return Inertia::render('Settings/Index', [
            'settings' => $settings,
            'inactivePillars' => ContentPillar::query()
                ->where('is_active', false)
                ->orderBy('label')
                ->get(['id', 'key', 'label', 'accent'])
                ->toArray(),
        ]);
    }

    /**
     * Short-polling endpoint (`GET /poll/updates?since=`) returning unread counts & genuinely new notifications.
     */
    public function pollUpdates(Request $request): JsonResponse
    {
        self::syncGlobalNotificationsIntoSession($request);
        $since = $request->query('since');
        $sinceTs = is_string($since) && $since !== '' ? strtotime($since) : false;

        /** @var array<int, array<string, mixed>> $notifications */
        $notifications = $request->hasSession() ? (array) $request->session()->get('sparc_v3.notifications', []) : [];

        $unreadCount = count(array_filter(
            $notifications,
            fn (array $n): bool => empty($n['readAt'])
        ));

        $newNotifications = [];
        if ($sinceTs !== false) {
            foreach ($notifications as $notif) {
                $createdTs = isset($notif['createdAt']) ? strtotime((string) $notif['createdAt']) : false;
                if ($createdTs !== false && $createdTs > $sinceTs && empty($notif['readAt'])) {
                    $newNotifications[] = $notif;
                }
            }
        }

        $todayStr = now()->toDateString();
        $hasContentTable = Schema::hasTable('content_items');
        $overdueCount = $hasContentTable
            ? ContentItem::where('status', '!=', 'published')
                ->whereNotNull('production_deadline')
                ->whereDate('production_deadline', '<', $todayStr)
                ->count()
            : 0;

        $publishTodayCount = $hasContentTable
            ? ContentItem::where('status', 'ready_to_publish')
                ->whereDate('publish_date', $todayStr)
                ->count()
            : 0;

        $pendingHaloTickets = Schema::hasTable('haloapu_tickets')
            ? HaloApuTicket::where('sync_status', 'pending')->count()
            : 0;

        // Non-blocking fallback runner for due Instagram Auto-Publish schedules when system cron is absent
        if (
            ! app()->runningUnitTests()
            && Schema::hasTable('instagram_schedules')
            && Cache::add('sparc_ig_poll_sched_lock', true, now()->addSeconds(55))
        ) {
            $hasDue = InstagramSchedule::query()
                ->whereIn('status', ['queued', 'processing'])
                ->where(function ($q): void {
                    $q->whereNull('scheduled_at')->orWhere('scheduled_at', '<=', now());
                })
                ->exists();

            if ($hasDue) {
                dispatch(static function (): void {
                    try {
                        $service = new InstagramGraphService;
                        if (! $service->isConfigured()) {
                            return;
                        }
                        $due = InstagramSchedule::query()
                            ->whereIn('status', ['queued', 'processing'])
                            ->where(function ($q): void {
                                $q->whereNull('scheduled_at')->orWhere('scheduled_at', '<=', now());
                            })
                            ->orderBy('scheduled_at')
                            ->limit(5)
                            ->get();
                        foreach ($due as $schedule) {
                            $service->publishSchedule($schedule);
                        }
                    } catch (\Throwable) {
                        // Non-fatal background schedule runner
                    }
                })->afterResponse();
            }
        }

        return response()->json([
            'server_time' => now()->toIso8601String(),
            'unread_notification_count' => $unreadCount,
            'new_halo_apu_tickets' => $pendingHaloTickets,
            'overdue_content_count' => $overdueCount,
            'upcoming_publish_today' => $publishTodayCount,
            'notifications' => array_slice($notifications, 0, 30),
            'new_notifications' => array_values($newNotifications),
        ]);
    }

    /**
     * Mark a single persistent notification as read.
     */
    public function markNotificationRead(Request $request, string $id): JsonResponse|RedirectResponse
    {
        self::hydrateWorkspace($request);
        /** @var array<int, array<string, mixed>> $notifications */
        $notifications = $request->session()->get('sparc_v3.notifications', []);
        $nowIso = now()->toIso8601String();

        foreach ($notifications as $idx => $notif) {
            if (($notif['id'] ?? '') === $id && empty($notif['readAt'])) {
                $notifications[$idx]['readAt'] = $nowIso;
            }
        }

        $request->session()->put('sparc_v3.notifications', $notifications);

        $unreadCount = count(array_filter($notifications, fn (array $n): bool => empty($n['readAt'])));

        if ($request->expectsJson() && ! $request->header('X-Inertia')) {
            return response()->json([
                'unread_notification_count' => $unreadCount,
                'notifications' => array_slice($notifications, 0, 30),
            ]);
        }

        return back();
    }

    /**
     * Mark all persistent notifications as read.
     */
    public function markAllNotificationsRead(Request $request): JsonResponse|RedirectResponse
    {
        self::hydrateWorkspace($request);
        /** @var array<int, array<string, mixed>> $notifications */
        $notifications = $request->session()->get('sparc_v3.notifications', []);
        $nowIso = now()->toIso8601String();

        foreach ($notifications as $idx => $notif) {
            if (empty($notif['readAt'])) {
                $notifications[$idx]['readAt'] = $nowIso;
            }
        }

        $request->session()->put('sparc_v3.notifications', $notifications);

        if ($request->expectsJson() && ! $request->header('X-Inertia')) {
            return response()->json([
                'unread_notification_count' => 0,
                'notifications' => array_slice($notifications, 0, 30),
            ]);
        }

        self::flashToast($request, 'success', 'Notifikasi Diperbarui', 'Seluruh notifikasi telah ditandai dibaca.');

        return back();
    }

    /**
     * Create a new SPARC v3 content item (`POST /content`).
     */
    private function resolveContentItem(string|int $id): ?ContentItem
    {
        if (is_numeric($id)) {
            return ContentItem::find($id);
        }

        $cleanId = str_replace(['ci-', 'p-'], '', (string) $id);
        if (is_numeric($cleanId)) {
            $found = ContentItem::find((int) $cleanId);
            if ($found) {
                return $found;
            }
        }

        return ContentItem::where('content_id', $id)->first()
            ?? ContentItem::where('ticket_id', $id)->first();
    }

    /**
     * Return full details (caption, brief, tasks, comments, history) for one ContentItem (`GET /content/{id}/detail`).
     */
    public function showContentDetail(Request $request, string $id): JsonResponse
    {
        $item = $this->resolveContentItem($id);
        if (! $item) {
            return response()->json(['message' => 'Konten tidak ditemukan.'], 404);
        }

        $relations = [
            'tasks',
            'comments' => static fn ($q) => $q->latest('id')->limit(30),
            'history' => static fn ($q) => $q->reorder('id', 'desc')->limit(25),
            'haloApuTicket',
        ];
        $item->load($relations);
        $item->setAttribute('_sparc_has_full_detail', true);

        return response()->json((new ContentItemResource($item))->resolve($request));
    }

    public function storeContent(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! (($state['can']['createContent'] ?? false) || ($state['can']['editContent'] ?? false))) {
            abort(403, 'Peran Anda tidak diizinkan membuat rencana konten baru.');
        }

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'platform' => ['required', 'string'],
            'format' => ['required', 'string'],
            'pillar' => ['required', 'string'],
            'pic_name' => ['required', 'string'],
            'priority' => ['required', 'string'],
            'production_deadline' => ['required', 'date'],
            'publish_date' => ['required', 'date'],
            'publish_time' => ['nullable', 'string'],
            'brief' => ['nullable', 'string'],
            'ref_design_url' => ['nullable', 'url:http,https', 'max:500'],
            'caption' => ['nullable', 'string'],
            'activity_title' => ['nullable', 'string'],
            'campaign_title' => ['nullable', 'string'],
            'status' => ['nullable', 'string'],
            'redirect_to' => ['nullable', 'string', 'in:content,stay'],
        ]);

        $redirectTo = $validated['redirect_to'] ?? 'content';
        unset($validated['redirect_to']);

        $targetStatus = self::normalizeStatus((string) ($validated['status'] ?? 'inbox'));
        if ($targetStatus === 'ready_to_publish' && ! ($state['can']['approveContent'] ?? false)) {
            abort(403, 'Anda tidak diizinkan menetapkan tahap awal ke Siap Tayang.');
        }
        if ($targetStatus === 'published' && ! ($state['can']['publishContent'] ?? false)) {
            abort(403, 'Anda tidak diizinkan menandai konten telah tayang.');
        }

        $item = ContentItem::create(array_merge($validated, [
            'status' => $targetStatus,
            'pic_avatar' => '',
            'created_by' => auth()->id(),
        ]));

        $item->history()->create([
            'from_status' => null,
            'to_status' => $item->status,
            'actor' => auth()->user()->name ?? ($state['currentUser']['name'] ?? 'System'),
            'note' => 'Item dibuat',
        ]);

        self::pushNotification(
            $request,
            'info',
            sprintf('Konten Baru %s', $item->content_id),
            sprintf('"%s" ditugaskan kepada %s (Tenggat produksi: %s).', $item->title, $item->pic_name, $item->production_deadline?->toDateString()),
            '/content'
        );

        self::flashToast($request, 'success', 'Konten dibuat', $item->content_id);

        if ($redirectTo === 'stay') {
            return back();
        }

        return redirect()->route('content.index');
    }

    /**
     * Inline or slide-over update of a SPARC v3 content item (`PATCH /content/{id}`).
     */
    public function updateContent(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['editContent']) {
            abort(403, 'Peran Anda tidak diizinkan mengubah data konten.');
        }

        $item = $this->resolveContentItem($id);
        if (! $item) {
            abort(404, 'Konten tidak ditemukan.');
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'required', 'string', 'max:255'],
            'platform' => ['sometimes', 'required', 'string'],
            'format' => ['sometimes', 'required', 'string'],
            'pillar' => ['sometimes', 'required', 'string'],
            'pic_name' => ['sometimes', 'required', 'string'],
            'priority' => ['sometimes', 'required', 'string'],
            'production_deadline' => ['sometimes', 'required', 'date'],
            'publish_date' => ['sometimes', 'required', 'date'],
            'publish_time' => ['nullable', 'string'],
            'brief' => ['nullable', 'string'],
            'caption' => ['nullable', 'string'],
            'activity_title' => ['nullable', 'string'],
            'campaign_title' => ['nullable', 'string'],
            'published_url' => ['nullable', 'url:http,https', 'max:500'],
            'ref_design_url' => ['nullable', 'url:http,https', 'max:500'],
            'result_design_url' => ['nullable', 'url:http,https', 'max:500'],
            'revision_note' => ['nullable', 'string', 'max:1000'],
            'performance_notes' => ['nullable', 'string'],
            'views' => ['nullable', 'integer', 'min:0'],
            'likes' => ['nullable', 'integer', 'min:0'],
            'comments_count' => ['nullable', 'integer', 'min:0'],
            'shares' => ['nullable', 'integer', 'min:0'],
        ]);

        $item->update($validated);

        if (! empty($validated['pic_name']) && $validated['pic_name'] !== 'Belum Ditugaskan' && $item->haloApuTicket) {
            $item->haloApuTicket->update([
                'assigned_operator_name' => $validated['pic_name'],
            ]);
        }

        self::flashToast($request, 'success', 'Konten diperbarui');

        return redirect()->route('content.index');
    }

    /**
     * Transition a content item's workflow status with SPARC v3 business rules & audit history (`PATCH /content/{id}/status`).
     */
    public function updateContentStatus(Request $request, string $id): RedirectResponse|JsonResponse
    {
        $auth = self::resolveAuthContextData($request);
        $canAnyStatusMove = ($auth['can']['editContent'] ?? false)
            || ($auth['can']['approveContent'] ?? false)
            || ($auth['can']['publishContent'] ?? false);

        if (! $canAnyStatusMove) {
            if (! $request->header('X-Inertia')) {
                abort(403, 'Peran Anda tidak diizinkan mengubah status konten.');
            }
            throw ValidationException::withMessages([
                'status' => 'Peran Anda hanya memiliki akses baca dan tidak dapat memindahkan status konten.',
            ]);
        }

        $validated = $request->validate([
            'status' => ['required', 'string'],
            'note' => ['nullable', 'string'],
            'result_design_url' => ['nullable', 'url:http,https', 'max:500'],
            'revision_note' => ['nullable', 'string', 'max:1000'],
            'published_url' => ['nullable', 'url:http,https', 'max:500', new SafeExternalUrl],
            'defer_link' => ['sometimes', 'boolean'],
            'ordered_ids' => ['sometimes', 'array'],
            'ordered_ids.*' => ['required'],
        ]);

        $targetStatus = self::normalizeStatus($validated['status']);

        if ($targetStatus === 'ready_to_publish' && ! ($auth['can']['approveContent'] ?? false)) {
            if (! $request->header('X-Inertia')) {
                abort(403, 'Hanya Kepala HUMAS atau Administrator yang dapat menyetujui konten ke tahap Siap Tayang.');
            }
            throw ValidationException::withMessages([
                'status' => 'Persetujuan ke tahap "Siap Tayang" hanya dapat dilakukan oleh peran yang memiliki izin persetujuan konten.',
            ]);
        }

        if ($targetStatus === 'published' && ! ($auth['can']['publishContent'] ?? false)) {
            if (! $request->header('X-Inertia')) {
                abort(403, 'Peran Anda tidak memiliki izin menandai konten tayang.');
            }
            throw ValidationException::withMessages([
                'status' => 'Status "Published" hanya dapat ditetapkan oleh peran yang memiliki izin publikasi konten.',
            ]);
        }

        if (! in_array($targetStatus, ['ready_to_publish', 'published'], true) && ! ($auth['can']['editContent'] ?? false)) {
            if (! $request->header('X-Inertia')) {
                abort(403, 'Peran Anda tidak diizinkan memindahkan konten ke tahap tersebut.');
            }
            throw ValidationException::withMessages([
                'status' => 'Peran Anda tidak memiliki izin mengubah tahap produksi konten.',
            ]);
        }

        $item = $this->resolveContentItem($id);
        if (! $item) {
            abort(404, 'Konten tidak ditemukan.');
        }

        if (
            $targetStatus === 'published'
            && $request->has('defer_link')
            && ! $request->boolean('defer_link')
            && trim((string) ($validated['published_url'] ?? '')) === ''
            && trim((string) ($item->published_url ?? '')) === ''
        ) {
            throw ValidationException::withMessages([
                'published_url' => 'Tautan publikasi Instagram wajib diisi kecuali Anda mengizinkan terbit tanpa link terlebih dahulu.',
            ]);
        }

        $old = $item->status;
        $updates = ['status' => $targetStatus];
        if ($request->has('result_design_url')) {
            $updates['result_design_url'] = $validated['result_design_url'];
        }
        if ($request->has('revision_note')) {
            $updates['revision_note'] = $validated['revision_note'];
        }
        if (array_key_exists('published_url', $validated) && trim((string) ($validated['published_url'] ?? '')) !== '') {
            $updates['published_url'] = trim((string) $validated['published_url']);
        }
        $item->update($updates);

        if (! empty($validated['ordered_ids'])) {
            $this->persistKanbanColumnOrder($targetStatus, $validated['ordered_ids'], $item);
        }

        if (! empty($validated['revision_note'])) {
            $item->comments()->create([
                'author' => auth()->user()->name ?? ($auth['currentUser']['name'] ?? 'System'),
                'role_label' => $auth['currentUser']['roleLabel'] ?? 'Pengguna',
                'comment' => $validated['revision_note'],
                'is_revision_note' => true,
            ]);
        }

        $item->history()->create([
            'from_status' => $old,
            'to_status' => $targetStatus,
            'actor' => auth()->user()->name ?? ($auth['currentUser']['name'] ?? 'System'),
            'note' => (string) $request->input('note', sprintf('Status diubah dari %s ke %s.', $old, $targetStatus)),
        ]);

        if (in_array($targetStatus, ['ready_to_publish', 'published'], true)) {
            $this->handlePostTransitionEffects($request, $item, $targetStatus, $item->published_url);
        }

        /** @var array<int, array<string, mixed>> $sItems */
        $sItems = $request->session()->get('sparc_v3.content_items', []);
        foreach ($sItems as $idx => $sItem) {
            if (($sItem['id'] ?? '') === $id || ($sItem['contentId'] ?? '') === $item->content_id) {
                $sItems[$idx]['status'] = $targetStatus;
                if (! empty($item->published_url)) {
                    $sItems[$idx]['publishedUrl'] = $item->published_url;
                }
            }
        }
        $request->session()->put('sparc_v3.content_items', $sItems);

        /** @var array<int, array<string, mixed>> $pItems */
        $pItems = $request->session()->get('sparc.planner_items', []);
        foreach ($pItems as $idx => $pItem) {
            if (($pItem['id'] ?? '') === $id) {
                $pItems[$idx]['status'] = $targetStatus;
            }
        }
        $request->session()->put('sparc.planner_items', $pItems);

        if ($request->expectsJson() && ! $request->header('X-Inertia')) {
            /** @var array<int, array<string, mixed>> $notifications */
            $notifications = $request->hasSession()
                ? (array) $request->session()->get('sparc_v3.notifications', [])
                : [];
            $unreadCount = count(array_filter(
                $notifications,
                static fn (array $n): bool => empty($n['readAt'])
            ));

            return response()->json([
                'ok' => true,
                'id' => (string) $item->id,
                'status' => $targetStatus,
                'publishedUrl' => $item->published_url,
                'workspaceBadges' => self::resolveLightweightNavigationBadges($request),
                'workspaceNotifications' => [
                    'unreadCount' => $unreadCount,
                    'items' => array_slice($notifications, 0, 30),
                    'serverTime' => now()->toIso8601String(),
                ],
            ]);
        }

        self::flashToast($request, 'success', 'Status diperbarui');

        return redirect()->back(fallback: route('content.index'));
    }

    /**
     * Apply shared HaloAPU auto-solve, IG link deduplication, deliverable sync, and reminder effects after status transitions.
     */
    private function handlePostTransitionEffects(
        Request $request,
        ContentItem $item,
        string $targetStatus,
        ?string $explicitPublishedUrl = null
    ): void {
        $haloService = app(HaloApuClientService::class);

        if ($targetStatus === 'ready_to_publish') {
            $haloService->handleReadyToPublishContent($item);
            $item->refresh();

            if (trim((string) ($item->published_url ?? '')) === '') {
                self::pushNotification(
                    $request,
                    'warning',
                    'Lengkapi Link Publikasi IG',
                    sprintf(
                        'Konten "%s" (%s) berstatus Siap Tayang. Lengkapi Link Upload Instagram saat sudah tayang agar HaloAPU menerima tautan akhir.',
                        $item->title,
                        $item->content_id
                    ),
                    '/content'
                );
            }

            return;
        }

        if ($targetStatus === 'published') {
            $url = trim((string) ($explicitPublishedUrl ?? $item->published_url ?? ''));
            if ($url !== '') {
                $haloService->linkPublishedUrlAndDeduplicate($item, $url);
                $item->refresh();
            }

            $haloService->handlePublishedContent($item, $item->published_url);

            if (trim((string) ($item->published_url ?? '')) === '') {
                self::pushNotification(
                    $request,
                    'warning',
                    'Link Publikasi Belum Diisi',
                    sprintf(
                        'Konten "%s" (%s) ditandai Published tanpa Link Upload Instagram. Mohon HUMAS segera melengkapi tautan postingan.',
                        $item->title,
                        $item->content_id
                    ),
                    '/content'
                );
            }
        }
    }

    /**
     * Silently persist intra-column Kanban card order (`PATCH /content/reorder`).
     */
    public function reorderContent(Request $request): RedirectResponse|JsonResponse
    {
        $auth = self::resolveAuthContextData($request);

        if (! ($auth['can']['editContent'] ?? false)) {
            if (! $request->header('X-Inertia')) {
                abort(403, 'Peran Anda tidak dapat mengubah urutan kartu konten.');
            }

            throw ValidationException::withMessages([
                'status' => 'Peran Anda tidak memiliki izin untuk mengubah urutan kartu konten.',
            ]);
        }

        $validated = $request->validate([
            'status' => ['required', 'string'],
            'ordered_ids' => ['required', 'array', 'min:1'],
            'ordered_ids.*' => ['required'],
        ]);

        $targetStatus = self::normalizeStatus($validated['status']);
        $this->persistKanbanColumnOrder($targetStatus, $validated['ordered_ids']);

        if ($request->expectsJson() && ! $request->header('X-Inertia')) {
            return response()->json([
                'ok' => true,
                'status' => $targetStatus,
                'ordered_ids' => array_values(array_map('strval', $validated['ordered_ids'])),
            ]);
        }

        return redirect()->back(fallback: route('content.index'));
    }

    /**
     * Persist sequential 0-based `kanban_order` values for items belonging to `$targetStatus`.
     *
     * @param  array<int, int|string>  $orderedIds
     */
    private function persistKanbanColumnOrder(string $targetStatus, array $orderedIds, ?ContentItem $movedItem = null): void
    {
        $numericIds = [];
        $stringKeys = [];
        $parsedEntries = [];

        foreach ($orderedIds as $rawId) {
            $rawStr = trim((string) $rawId);
            if ($rawStr === '') {
                continue;
            }
            if (ctype_digit($rawStr)) {
                $num = (int) $rawStr;
                $numericIds[$num] = $num;
                $parsedEntries[] = ['raw' => $rawStr, 'num' => $num];

                continue;
            }
            $clean = str_replace(['ci-', 'p-'], '', $rawStr);
            if (ctype_digit($clean)) {
                $num = (int) $clean;
                $numericIds[$num] = $num;
                $stringKeys[$rawStr] = $rawStr;
                $parsedEntries[] = ['raw' => $rawStr, 'num' => $num];

                continue;
            }
            $stringKeys[$rawStr] = $rawStr;
            $parsedEntries[] = ['raw' => $rawStr, 'num' => null];
        }

        if (empty($parsedEntries) && $movedItem === null) {
            return;
        }

        $candidates = empty($parsedEntries)
            ? collect()
            : ContentItem::query()
                ->where(function ($q) use ($numericIds, $stringKeys): void {
                    if (! empty($numericIds)) {
                        $q->whereIn('id', array_values($numericIds));
                    }
                    if (! empty($stringKeys)) {
                        $stringList = array_values($stringKeys);
                        $method = empty($numericIds) ? 'where' : 'orWhere';
                        $q->{$method}(function ($sq) use ($stringList): void {
                            $sq->whereIn('content_id', $stringList)
                                ->orWhereIn('ticket_id', $stringList);
                        });
                    }
                })
                ->get(['id', 'content_id', 'ticket_id', 'status', 'kanban_order']);

        $byId = [];
        $byContentId = [];
        $byTicketId = [];
        foreach ($candidates as $candidate) {
            $byId[(int) $candidate->id] = $candidate;
            if (! empty($candidate->content_id)) {
                $byContentId[(string) $candidate->content_id] = $candidate;
            }
            if (! empty($candidate->ticket_id)) {
                $byTicketId[(string) $candidate->ticket_id] = $candidate;
            }
        }

        $orderedModels = [];
        $seenIds = [];
        foreach ($parsedEntries as $entry) {
            $resolved = null;
            if ($entry['num'] !== null && isset($byId[$entry['num']])) {
                $resolved = $byId[$entry['num']];
            } elseif (isset($byContentId[$entry['raw']])) {
                $resolved = $byContentId[$entry['raw']];
            } elseif (isset($byTicketId[$entry['raw']])) {
                $resolved = $byTicketId[$entry['raw']];
            }

            if (! $resolved || isset($seenIds[(int) $resolved->id])) {
                continue;
            }

            if (self::normalizeStatus((string) $resolved->status) !== $targetStatus) {
                continue;
            }

            $seenIds[(int) $resolved->id] = true;
            $orderedModels[] = $resolved;
        }

        if ($movedItem !== null && ! isset($seenIds[(int) $movedItem->id]) && self::normalizeStatus((string) $movedItem->status) === $targetStatus) {
            $orderedModels[] = $movedItem;
        }

        if (empty($orderedModels)) {
            return;
        }

        DB::transaction(function () use ($orderedModels): void {
            foreach ($orderedModels as $position => $model) {
                if ($model->kanban_order === null || (int) $model->kanban_order !== $position) {
                    ContentItem::whereKey($model->id)->update(['kanban_order' => $position]);
                }
            }
        });
    }

    /**
     * Bulk update status, priority, or PIC on Content Plan (`POST /content/bulk` — Manager & Admin only).
     */
    public function bulkUpdateContent(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['bulkEditContent'] ?? false)) {
            abort(403, 'Aksi massal hanya diizinkan untuk peran yang memiliki izin edit massal.');
        }

        $validated = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['required'],
            'status' => ['nullable', 'string', 'max:40'],
            'priority' => ['nullable', 'string', 'max:40'],
            'pic_name' => ['nullable', 'string', 'max:120'],
            'publish_date' => ['nullable', 'date'],
            'published_urls' => ['nullable', 'array'],
            'published_urls.*' => ['nullable', 'url:http,https', 'max:500', new SafeExternalUrl],
            'defer_missing_links' => ['sometimes', 'boolean'],
            'fields' => ['nullable', 'array'],
            'fields.status' => ['nullable', 'string', 'max:40'],
            'fields.priority' => ['nullable', 'string', 'max:40'],
            'fields.pic_name' => ['nullable', 'string', 'max:120'],
            'fields.publish_date' => ['nullable', 'date'],
        ]);

        $allowed = ['status', 'priority', 'pic_name', 'publish_date'];
        $updates = [];

        if (is_array($validated['fields'] ?? null)) {
            foreach ($allowed as $field) {
                if (array_key_exists($field, $validated['fields']) && $validated['fields'][$field] !== null && $validated['fields'][$field] !== '') {
                    $updates[$field] = $validated['fields'][$field];
                }
            }
        }

        foreach ($allowed as $field) {
            if (array_key_exists($field, $validated) && $validated[$field] !== null && $validated[$field] !== '') {
                $updates[$field] = $validated[$field];
            }
        }

        if (isset($updates['status'])) {
            $normalizedStatus = self::normalizeStatus((string) $updates['status']);
            if ($normalizedStatus === 'ready_to_publish' && ! ($state['can']['approveContent'] ?? false)) {
                abort(403, 'Anda tidak diizinkan menyetujui konten ke tahap Siap Tayang.');
            }
            if ($normalizedStatus === 'published' && ! ($state['can']['publishContent'] ?? false)) {
                abort(403, 'Anda tidak diizinkan menandai konten telah tayang.');
            }
            $updates['status'] = $normalizedStatus;
        }

        /** @var array<string, string|null> $publishedUrls */
        $publishedUrls = is_array($validated['published_urls'] ?? null) ? $validated['published_urls'] : [];
        $targetStatus = $updates['status'] ?? null;

        if (! empty($updates) || ! empty($publishedUrls)) {
            $targetIds = array_values(array_map('strval', $validated['ids']));
            $numericIds = [];
            $codes = [];
            foreach ($targetIds as $tid) {
                $clean = str_replace(['ci-', 'p-'], '', $tid);
                if (ctype_digit($clean)) {
                    $numericIds[] = (int) $clean;
                }
                $codes[] = $tid;
            }

            $items = ContentItem::query()
                ->where(function ($q) use ($numericIds, $codes): void {
                    $q->whereIn('content_id', $codes);
                    if (! empty($numericIds)) {
                        $q->orWhereIn('id', $numericIds);
                    }
                })
                ->with('haloApuTicket')
                ->get();

            $resolveItemUrl = static function (ContentItem $item) use ($publishedUrls): string {
                $raw = $publishedUrls[(string) $item->id]
                    ?? $publishedUrls[(string) $item->content_id]
                    ?? $publishedUrls['ci-'.$item->id]
                    ?? $publishedUrls['p-'.$item->id]
                    ?? null;

                return trim((string) ($raw ?? ''));
            };

            if (
                $targetStatus === 'published'
                && $request->has('defer_missing_links')
                && ! $request->boolean('defer_missing_links')
            ) {
                foreach ($items as $item) {
                    if ($resolveItemUrl($item) === '' && trim((string) ($item->published_url ?? '')) === '') {
                        throw ValidationException::withMessages([
                            'published_urls' => sprintf(
                                'Tautan publikasi untuk "%s" (%s) wajib diisi atau aktifkan opsi tunda tautan.',
                                $item->title,
                                $item->content_id
                            ),
                        ]);
                    }
                }
            }

            $actorName = auth()->user()->name ?? ($state['currentUser']['name'] ?? 'System');

            DB::transaction(function () use ($items, $updates, $resolveItemUrl, $actorName, $request): void {
                foreach ($items as $item) {
                    $itemUpdates = $updates;
                    $perItemUrl = $resolveItemUrl($item);
                    if ($perItemUrl !== '') {
                        $itemUpdates['published_url'] = $perItemUrl;
                    }

                    if (empty($itemUpdates)) {
                        continue;
                    }

                    $oldStatus = $item->status;
                    $item->update($itemUpdates);

                    if (! empty($itemUpdates['pic_name']) && $itemUpdates['pic_name'] !== 'Belum Ditugaskan' && $item->haloApuTicket) {
                        $item->haloApuTicket->update([
                            'assigned_operator_name' => $itemUpdates['pic_name'],
                        ]);
                    }

                    if (isset($itemUpdates['status'])) {
                        if ($oldStatus !== $itemUpdates['status']) {
                            $item->history()->create([
                                'from_status' => $oldStatus,
                                'to_status' => $itemUpdates['status'],
                                'actor' => $actorName,
                                'note' => sprintf('Bulk update status dari %s ke %s.', $oldStatus, $itemUpdates['status']),
                            ]);
                        }

                        if (in_array($itemUpdates['status'], ['ready_to_publish', 'published'], true)) {
                            $this->handlePostTransitionEffects(
                                $request,
                                $item,
                                $itemUpdates['status'],
                                $perItemUrl !== '' ? $perItemUrl : $item->published_url
                            );
                        }
                    } elseif ($perItemUrl !== '' && $item->status === 'published') {
                        $this->handlePostTransitionEffects($request, $item, 'published', $perItemUrl);
                    }
                }
            });
        }

        self::flashToast($request, 'success', 'Bulk update berhasil');

        return redirect()->route('content.index');
    }

    /**
     * Duplicate an existing content item with a fresh `SPARC-2026-XXXX` ID (`POST /content/{id}/duplicate`).
     */
    public function duplicateContent(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['editContent']) {
            abort(403, 'Peran Anda tidak diizinkan menduplikasi rencana konten.');
        }

        $original = is_numeric($id)
            ? ContentItem::with(['tasks'])->find($id)
            : (ContentItem::with(['tasks'])->where('content_id', $id)->first() ?? ContentItem::with(['tasks'])->find(str_replace('ci-', '', $id)));

        if (! $original) {
            self::flashToast($request, 'error', 'Gagal Menduplikasi', 'Item sumber tidak ditemukan.');

            return redirect()->route('content.index');
        }

        $clone = $original->replicate(['content_id', 'published_url', 'kanban_order', 'created_at', 'updated_at']);
        $clone->title = '[Duplikat] '.$original->title;
        $clone->status = 'inbox';
        $clone->kanban_order = null;
        $clone->save();

        foreach ($original->tasks as $task) {
            $clone->tasks()->create($task->only(['title', 'task_type', 'assigned_to', 'due_date']) + ['status' => 'todo']);
        }

        $clone->history()->create([
            'from_status' => null,
            'to_status' => 'inbox',
            'actor' => auth()->user()->name ?? ($state['currentUser']['name'] ?? 'System'),
            'note' => sprintf('Diduplikasi dari %s.', $original->content_id),
        ]);

        self::flashToast($request, 'success', 'Konten diduplikat', $clone->content_id);

        return redirect()->route('content.index');
    }

    /**
     * Soft-delete a content item into Trash (`DELETE /content/{id}`).
     */
    public function destroyContent(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! (($state['can']['deleteContent'] ?? false) || ($state['can']['editContent'] ?? false))) {
            abort(403, 'Peran Anda tidak diizinkan menghapus rencana konten.');
        }

        $item = $this->resolveContentItem($id);
        if (! $item) {
            abort(404, 'Konten tidak ditemukan.');
        }

        $item->delete();

        self::flashToast($request, 'success', 'Konten dihapus ke Trash');

        return redirect()->route('content.index');
    }

    /**
     * Add a production task to a content item (`POST /tasks`).
     */
    public function storeTask(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['updateTasks']) {
            abort(403, 'Peran Anda tidak diizinkan menambah tugas produksi.');
        }

        $validated = $request->validate([
            'content_item_id' => ['required'],
            'title' => ['required', 'string', 'max:255'],
            'task_type' => ['required', 'string'],
            'assigned_to' => ['required', 'string'],
            'due_date' => ['nullable', 'date'],
        ]);

        $item = $this->resolveContentItem($validated['content_item_id']);
        if ($item) {
            $item->tasks()->create([
                'title' => $validated['title'],
                'task_type' => $validated['task_type'],
                'status' => 'todo',
                'assigned_to' => $validated['assigned_to'],
                'due_date' => $validated['due_date'] ?? null,
            ]);
        } else {
            /** @var array<int, array<string, mixed>> $items */
            $items = $request->session()->get('sparc_v3.content_items', []);
            foreach ($items as $idx => $sItem) {
                if (($sItem['id'] ?? '') === $validated['content_item_id']) {
                    $tasks = is_array($sItem['tasks'] ?? null) ? $sItem['tasks'] : [];
                    $tasks[] = [
                        'id' => 't-'.Str::lower(Str::random(6)),
                        'title' => $validated['title'],
                        'taskType' => $validated['task_type'],
                        'status' => 'todo',
                        'assignedTo' => $validated['assigned_to'],
                        'dueDate' => $validated['due_date'] ?? '',
                    ];
                    $items[$idx]['tasks'] = $tasks;
                }
            }
            $request->session()->put('sparc_v3.content_items', $items);
        }

        self::pushNotification(
            $request,
            'info',
            'Tugas Produksi Baru',
            sprintf('Tugas "%s" ditugaskan kepada %s.', $validated['title'], $validated['assigned_to']),
            '/planner'
        );

        self::flashToast($request, 'success', 'Task ditambahkan');

        return redirect()->back(fallback: route('content.index'));
    }

    /**
     * Toggle a production subtask status (`PATCH /tasks/{id}/status`).
     */
    public function toggleTaskStatus(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['updateTasks']) {
            abort(403, 'Peran Anda tidak diizinkan mengubah status tugas.');
        }

        $task = is_numeric($id)
            ? ContentTask::find($id)
            : (ContentTask::find(str_replace('t-', '', $id)) ?? ContentTask::find($id));

        $nextStatus = $task?->status === 'done' ? 'todo' : 'done';
        if ($request->filled('status')) {
            $nextStatus = (string) $request->input('status');
        }

        if ($task) {
            $task->update(['status' => $nextStatus]);
        } else {
            /** @var array<int, array<string, mixed>> $items */
            $items = $request->session()->get('sparc_v3.content_items', []);
            foreach ($items as $idx => $item) {
                $tasks = is_array($item['tasks'] ?? null) ? $item['tasks'] : [];
                foreach ($tasks as $tIdx => $taskItem) {
                    if (($taskItem['id'] ?? '') === $id) {
                        $tasks[$tIdx]['status'] = $nextStatus;
                    }
                }
                $items[$idx]['tasks'] = $tasks;
            }
            $request->session()->put('sparc_v3.content_items', $items);
        }

        self::flashToast($request, 'info', 'Status Tugas Diperbarui');

        return redirect()->back(fallback: route('content.index'));
    }

    /**
     * Add a team comment or revision note (`POST /content/{id}/comments`).
     */
    public function storeComment(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['updateTasks']) {
            abort(403, 'Peran Anda tidak diizinkan menambahkan catatan.');
        }

        $request->validate([
            'comment' => ['required', 'string'],
            'is_revision_note' => ['nullable', 'boolean'],
        ]);

        $isRevision = $request->boolean('is_revision_note');
        $item = $this->resolveContentItem($id);

        if ($item) {
            $item->comments()->create([
                'author' => auth()->user()->name ?? ($state['currentUser']['name'] ?? 'Sistem'),
                'role_label' => $state['currentUser']['roleLabel'] ?? 'Pengguna',
                'comment' => $request->input('comment'),
                'is_revision_note' => $isRevision,
            ]);
        } else {
            /** @var array<int, array<string, mixed>> $items */
            $items = $request->session()->get('sparc_v3.content_items', []);
            foreach ($items as $idx => $sItem) {
                if (($sItem['id'] ?? '') === $id) {
                    $comments = is_array($sItem['comments'] ?? null) ? $sItem['comments'] : [];
                    $comments[] = [
                        'id' => 'cm-'.Str::lower(Str::random(5)),
                        'author' => $state['currentUser']['name'],
                        'roleLabel' => $state['currentUser']['roleLabel'],
                        'comment' => $request->input('comment'),
                        'isRevisionNote' => $isRevision,
                        'createdAt' => 'Baru saja',
                    ];
                    $items[$idx]['comments'] = $comments;
                }
            }
            $request->session()->put('sparc_v3.content_items', $items);
        }

        if ($isRevision) {
            self::pushNotification(
                $request,
                'warning',
                sprintf('Catatan Revisi pada %s', $item->content_id ?? 'Konten'),
                sprintf('%s menambahkan catatan revisi: "%s"', auth()->user()->name ?? ($state['currentUser']['name'] ?? 'Sistem'), Str::limit($request->input('comment'), 60)),
                '/planner'
            );
        }

        self::flashToast($request, 'success', 'Komentar ditambahkan');

        return redirect()->back(fallback: route('content.index'));
    }

    /**
     * Sync performance metrics from Meta/Instagram Graph API (`POST /content/{id}/sync-instagram`).
     */
    public function syncInstagramContentMetric(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['editContent']) {
            abort(403, 'Peran Anda tidak diizinkan mengubah metrik konten.');
        }

        $validated = $request->validate([
            'published_url' => ['nullable', 'url:http,https', 'max:500', new SafeExternalUrl],
            'mark_published' => ['sometimes', 'boolean'],
        ]);

        if ($request->boolean('mark_published') && ! ($state['can']['publishContent'] ?? false)) {
            abort(403, 'Peran Anda tidak diizinkan menandai konten telah tayang.');
        }

        $item = $this->resolveContentItem($id);
        if (! $item) {
            abort(404, 'Konten tidak ditemukan.');
        }

        $submittedUrl = trim((string) ($validated['published_url'] ?? ''));
        $shouldPublish = $request->boolean('mark_published')
            || ($item->status !== 'published' && $submittedUrl !== '' && ($state['can']['publishContent'] ?? false));

        if ($submittedUrl !== '') {
            $item->update(['published_url' => $submittedUrl]);
        }

        if (empty($item->published_url)) {
            self::flashToast($request, 'error', 'Tautan Belum Diisi', 'Silakan isi Link Upload Instagram pada tab Performa terlebih dahulu.');

            return back();
        }

        $service = new InstagramGraphService;
        if (! $service->isConfigured()) {
            self::flashToast($request, 'error', 'Meta Graph API Belum Dikonfigurasi', 'Masukkan Instagram Account ID dan Access Token di menu Pengaturan.');

            return back();
        }

        $result = $service->fetchMediaMetrics($item->published_url);

        if (! ($result['success'] ?? false)) {
            self::flashToast($request, 'error', 'Sinkronisasi Instagram Gagal', $result['error'] ?? 'Gagal menarik data dari server Meta.');

            return back();
        }

        $haloService = app(HaloApuClientService::class);
        $actorName = auth()->user()->name ?? ($state['currentUser']['name'] ?? 'System');

        DB::transaction(function () use ($item, $result, $shouldPublish, $haloService, $actorName): void {
            $haloService->deduplicateAutoSyncDuplicates(
                $item,
                (string) $item->published_url,
                isset($result['media_id']) ? (string) $result['media_id'] : null
            );

            $metricUpdates = [
                'ig_media_id' => $result['media_id'] ?? $item->ig_media_id,
                'ig_media_url' => $result['media_url'] ?? $item->ig_media_url,
                'ig_thumbnail_url' => $result['thumbnail_url'] ?? $item->ig_thumbnail_url,
                'reach' => $result['reach'] ?? $item->reach,
                'views' => $result['views'] ?? $item->views,
                'likes' => $result['likes'] ?? $item->likes,
                'comments_count' => $result['comments_count'] ?? $item->comments_count,
                'shares' => $result['shares'] ?? $item->shares,
                'saves' => $result['saves'] ?? $item->saves,
                'reels_watch_time' => $result['reels_watch_time'] ?? $item->reels_watch_time,
                'reels_avg_watch_time' => $result['reels_avg_watch_time'] ?? $item->reels_avg_watch_time,
                'metrics_synced_at' => now(),
            ];

            $oldStatus = $item->status;
            if ($shouldPublish && $oldStatus !== 'published') {
                $metricUpdates['status'] = 'published';
            }

            $item->update($metricUpdates);

            if ($shouldPublish && $oldStatus !== 'published') {
                $item->history()->create([
                    'from_status' => $oldStatus,
                    'to_status' => 'published',
                    'actor' => $actorName,
                    'note' => sprintf('Ditandai tayang melalui sinkronisasi postingan Instagram (%s).', $item->published_url),
                ]);
            }

            $item->history()->create([
                'from_status' => $item->status,
                'to_status' => $item->status,
                'actor' => $actorName,
                'note' => sprintf('Metrik Instagram disinkronkan: %s views, %s suka, %s komentar, %s share.', number_format((float) ($result['views'] ?? 0)), number_format((float) ($result['likes'] ?? 0)), number_format((float) ($result['comments_count'] ?? 0)), number_format((float) ($result['shares'] ?? 0))),
            ]);
        });

        $item->refresh();
        if ($item->status === 'published') {
            $haloService->handlePublishedContent($item, $item->published_url);
        }

        self::flashToast(
            $request,
            'success',
            'Metrik Instagram Berhasil Ditarik',
            sprintf('%s views, %s suka, %s komentar tersimpan dari Meta Graph API.', number_format((float) ($result['views'] ?? 0)), number_format((float) ($result['likes'] ?? 0)), number_format((float) ($result['comments_count'] ?? 0)))
        );

        return back();
    }

    /**
     * Fetch recent Instagram media items for quick selection (`GET /content/instagram/recent-media`).
     */
    public function getRecentInstagramMedia(Request $request): JsonResponse
    {
        $service = new InstagramGraphService;
        if (! $service->isConfigured()) {
            return response()->json([
                'success' => false,
                'error' => 'Kredensial Meta/Instagram Graph API belum lengkap.',
                'media' => [],
            ], 400);
        }

        $forceRefresh = $request->boolean('refresh');
        $media = $service->getRecentMedia(16, $forceRefresh);

        $conn = null;
        if (Schema::hasTable('instagram_connections')) {
            try {
                $conn = InstagramConnection::current();
            } catch (\Throwable) {
                // Ignore
            }
        }
        $username = $conn?->username ?: (string) (session('sparc_v3.settings.instagram.username') ?? 'instagram_user');

        return response()->json([
            'success' => true,
            'username' => $username,
            'media' => $media,
        ]);
    }

    /**
     * 1-Click bulk synchronize performance metrics for all published Instagram content items (`POST /content/instagram/sync-all`).
     */
    public function syncAllInstagramMetrics(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['editContent'] || $state['can']['managePublishing'])) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan metrik konten.');
        }

        $service = new InstagramGraphService;
        if (! $service->isConfigured()) {
            self::flashToast(
                $request,
                'error',
                'Meta Graph API Belum Terhubung',
                'Hubungkan akun Instagram terlebih dahulu melalui menu Pengaturan.'
            );

            return back();
        }

        $result = $service->syncAndAutoImportRecentMedia(0, true);

        if (! ($result['success'] ?? false)) {
            self::flashToast(
                $request,
                'error',
                'Sinkronisasi Massal Gagal',
                $result['error'] ?? 'Terjadi kesalahan saat berkomunikasi dengan server Meta.'
            );

            return back();
        }

        $this->syncSessionPublicationsFromIgResult($request, $result['synced_items']);
        self::flashToast(
            $request,
            'success',
            'Sinkronisasi Massal Selesai',
            sprintf(
                '%d konten Instagram berhasil diperbarui (%d postingan baru diimpor).',
                $result['synced_count'],
                $result['imported_count'] ?? 0
            )
        );

        return back();
    }

    /**
     * Execute one resumable Instagram sync batch (`POST /content/instagram/sync-batch`) for unlimited cPanel-safe sync.
     */
    public static function instagramArchiveCursorCacheKey(): string
    {
        $accountId = Schema::hasTable('instagram_connections')
            ? (string) (InstagramConnection::current()->account_id ?: 'default')
            : 'default';

        return 'sparc_ig_archive_cursor_'.$accountId;
    }

    public function syncInstagramBatch(Request $request): JsonResponse
    {
        $auth = self::resolveAuthContextData($request);
        $can = $auth['can'] ?? [];
        if (! (($can['editContent'] ?? false) || ($can['managePublishing'] ?? false))) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan metrik konten.');
        }

        $validated = $request->validate([
            'after' => ['nullable', 'string', 'max:1000'],
            'batch_size' => ['nullable', 'integer', 'min:10', 'max:100'],
            'finish' => ['nullable', 'boolean'],
            'mode' => ['nullable', 'string', 'in:smart,archive'],
            'sync_insights' => ['nullable', 'boolean'],
            'resume' => ['nullable', 'boolean'],
            'reset_cursor' => ['nullable', 'boolean'],
        ]);

        $service = new InstagramGraphService;
        if (! $service->isConfigured()) {
            return response()->json([
                'success' => false,
                'error' => 'Kredensial Instagram Graph API belum terhubung. Hubungkan akun Instagram di menu Pengaturan terlebih dahulu.',
            ], 422);
        }

        if ($request->boolean('finish')) {
            $service->syncAccountProfileAndInsights();

            return response()->json([
                'success' => true,
                'finished' => true,
            ]);
        }

        $mode = (string) ($validated['mode'] ?? 'smart');
        $cursorKey = self::instagramArchiveCursorCacheKey();
        if ($request->boolean('reset_cursor')) {
            Cache::forget($cursorKey);
        }

        $after = isset($validated['after']) && trim((string) $validated['after']) !== ''
            ? trim((string) $validated['after'])
            : null;

        if ($after === null && $mode === 'archive' && $request->boolean('resume', true)) {
            $cachedCursor = Cache::get($cursorKey);
            if (is_string($cachedCursor) && $cachedCursor !== '') {
                $after = $cachedCursor;
            }
        }

        $batchSize = (int) ($validated['batch_size'] ?? ($mode === 'archive' ? 100 : 50));
        $syncInsights = $request->has('sync_insights')
            ? $request->boolean('sync_insights')
            : ($mode !== 'archive');
        $cacheThumbnails = $mode !== 'archive' && $after === null;

        $result = $service->syncAndAutoImportRecentMedia(
            $batchSize,
            true,
            $after,
            $syncInsights,
            $cacheThumbnails
        );

        if (! ($result['success'] ?? false)) {
            return response()->json([
                'success' => false,
                'rate_limited' => (bool) ($result['rate_limited'] ?? false),
                'saved_archive_cursor' => Cache::get($cursorKey),
                'error' => $result['error'] ?? 'Terjadi kesalahan saat berkomunikasi dengan server Meta.',
            ], ($result['rate_limited'] ?? false) ? 429 : 422);
        }

        $this->syncSessionPublicationsFromIgResult($request, $result['synced_items']);

        $nextCursor = $result['next_cursor'] ?? null;
        $hasMore = (bool) ($result['has_more'] ?? false);

        if ($mode === 'archive') {
            if ($hasMore && is_string($nextCursor) && $nextCursor !== '') {
                Cache::forever($cursorKey, $nextCursor);
            } else {
                Cache::forget($cursorKey);
            }
        }

        $fetchedCount = (int) ($result['fetched_count'] ?? count($result['synced_items']));
        $importedCount = (int) ($result['imported_count'] ?? 0);

        return response()->json([
            'success' => true,
            'mode' => $mode,
            'fetched_count' => $fetchedCount,
            'synced_count' => (int) ($result['synced_count'] ?? 0),
            'imported_count' => $importedCount,
            'all_existing' => $importedCount === 0 && $fetchedCount > 0,
            'next_cursor' => $nextCursor,
            'has_more' => $hasMore,
            'saved_archive_cursor' => Cache::get($cursorKey),
        ]);
    }

    /**
     * Backfill `/insights` for archived IG posts that were imported rapidly without insights (`POST /content/instagram/sync-insights-batch`).
     */
    public function syncInstagramInsightsBatch(Request $request): JsonResponse
    {
        $auth = self::resolveAuthContextData($request);
        $can = $auth['can'] ?? [];
        if (! (($can['editContent'] ?? false) || ($can['managePublishing'] ?? false))) {
            abort(403, 'Peran Anda tidak diizinkan menyinkronkan metrik konten.');
        }

        $validated = $request->validate([
            'batch_size' => ['nullable', 'integer', 'min:5', 'max:60'],
        ]);

        $service = new InstagramGraphService;
        $res = $service->syncMissingInsightsBatch((int) ($validated['batch_size'] ?? 30));

        if (! ($res['success'] ?? false)) {
            return response()->json($res, 422);
        }

        return response()->json($res);
    }

    /**
     * Mirror synchronized Instagram metrics into session publications array for the Performance Report table.
     *
     * @param  array<int, array<string, mixed>>  $syncedItems
     */
    private function syncSessionPublicationsFromIgResult(Request $request, array $syncedItems): void
    {
        if (empty($syncedItems)) {
            return;
        }

        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $request->session()->get('sparc_v3.publications', []);
        $updatedPubs = false;

        foreach ($syncedItems as $synced) {
            foreach ($pubs as $idx => $pub) {
                if (
                    strcasecmp((string) ($pub['contentId'] ?? ''), (string) ($synced['content_id'] ?? '')) === 0
                    && strtolower((string) ($pub['platform'] ?? '')) === 'instagram'
                ) {
                    $pubs[$idx]['metrics'] = [
                        'reach' => isset($synced['reach']) && $synced['reach'] !== null ? (int) $synced['reach'] : (int) ($synced['views'] ?? 0),
                        'impressions' => (int) ($synced['views'] ?? 0),
                        'views' => (int) ($synced['views'] ?? 0),
                        'likes' => (int) ($synced['likes'] ?? 0),
                        'comments' => (int) ($synced['comments_count'] ?? 0),
                        'shares' => (int) ($synced['shares'] ?? 0),
                        'saves' => isset($synced['saves']) && $synced['saves'] !== null ? (int) $synced['saves'] : null,
                        'clicks' => null,
                        'source' => 'api',
                        'recordedAt' => self::TODAY.' '.now()->format('H:i'),
                    ];
                    $updatedPubs = true;
                }
            }
        }

        if ($updatedPubs) {
            $request->session()->put('sparc_v3.publications', $pubs);
        }
    }

    /**
     * Create an institutional activity on the Calendar (`POST /calendar/activities`).
     */
    public function storeActivity(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['manageActivities']) {
            abort(403, 'Hanya Admin, Kepala HUMAS, atau Planner yang dapat menambah agenda kelembagaan.');
        }

        $validated = $request->validate(
            [
                'title' => ['required', 'string', 'min:3', 'max:180'],
                'activity_date' => ['required', 'date'],
                'type' => ['required', 'string', 'in:agenda,event,hari_besar,kampanye,momentum'],
                'description' => ['nullable', 'string', 'max:500'],
            ],
            [
                'title.required' => 'Nama agenda atau momentum kelembagaan wajib diisi.',
                'activity_date.required' => 'Tanggal kegiatan wajib diisi.',
            ]
        );

        /** @var array<int, array<string, mixed>> $activities */
        $activities = $request->session()->get('sparc_v3.activities', []);
        $activities[] = [
            'id' => 'act-'.Str::lower(Str::random(5)),
            'title' => $validated['title'],
            'activityDate' => $validated['activity_date'],
            'type' => $validated['type'],
            'description' => $validated['description'] ?? '',
            'linkedCount' => 0,
        ];
        $request->session()->put('sparc_v3.activities', $activities);

        self::flashToast(
            $request,
            'success',
            'Agenda Kelembagaan Disimpan',
            sprintf('"%s" terjadwal pada kalender operasional (%s).', $validated['title'], $validated['activity_date'])
        );

        return back();
    }

    /**
     * Reschedule an activity or content schedule (`PATCH /calendar/reschedule`).
     */
    public function rescheduleCalendarItem(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['editContent']) {
            if (! $request->header('X-Inertia')) {
                abort(403, 'Peran Anda tidak diizinkan menjadwal ulang kalender.');
            }
            throw ValidationException::withMessages([
                'date' => 'Peran Anda tidak memiliki izin untuk mengubah jadwal kalender.',
            ]);
        }

        $validated = $request->validate([
            'entity_type' => ['required', 'string', 'in:activity,production,publish'],
            'entity_id' => ['required', 'string'],
            'date' => ['required', 'date'],
        ]);

        if ($validated['entity_type'] === 'activity') {
            /** @var array<int, array<string, mixed>> $activities */
            $activities = $request->session()->get('sparc_v3.activities', []);
            foreach ($activities as $idx => $act) {
                if (($act['id'] ?? '') === $validated['entity_id']) {
                    $activities[$idx]['activityDate'] = $validated['date'];
                }
            }
            $request->session()->put('sparc_v3.activities', $activities);
        } else {
            // Persist to database if Eloquent model exists
            $dbItem = ContentItem::where('id', $validated['entity_id'])
                ->orWhere('content_id', $validated['entity_id'])
                ->first();

            if ($dbItem) {
                if ($validated['entity_type'] === 'production') {
                    $dbItem->update(['production_deadline' => $validated['date']]);
                } else {
                    $dbItem->update(['publish_date' => $validated['date']]);
                }
            }

            /** @var array<int, array<string, mixed>> $items */
            $items = $request->session()->get('sparc_v3.content_items', []);
            foreach ($items as $idx => $item) {
                if (($item['id'] ?? '') === $validated['entity_id'] || ($item['contentId'] ?? '') === $validated['entity_id']) {
                    if ($validated['entity_type'] === 'production') {
                        $items[$idx]['productionDeadline'] = $validated['date'];
                    } else {
                        $items[$idx]['publishDate'] = $validated['date'];
                    }
                }
            }
            $request->session()->put('sparc_v3.content_items', $items);
        }

        self::flashToast(
            $request,
            'success',
            'Jadwal Berhasil Diperbarui',
            sprintf('Tanggal berhasil dipindahkan ke %s.', $validated['date'])
        );

        return back();
    }

    /**
     * Delete an item from the calendar (`DELETE /calendar/items`).
     */
    public function destroyCalendarItem(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['editContent']) {
            abort(403, 'Peran Anda tidak diizinkan menghapus jadwal kalender.');
        }

        $validated = $request->validate([
            'uid' => ['required', 'string'],
            'entity_type' => ['required', 'string', 'in:activity,production,publish'],
            'entity_id' => ['required', 'string'],
        ]);

        $uid = $validated['uid'];
        $entityType = $validated['entity_type'];
        $entityId = $validated['entity_id'];

        $idCandidates = array_values(array_unique(array_filter([
            $entityId,
            $uid,
            preg_replace('/^act-/', '', $entityId),
            preg_replace('/^act-/', '', $uid),
            'act-'.ltrim($entityId, 'act-'),
            'act-'.ltrim($uid, 'act-'),
            'e-'.preg_replace('/^(ev|e)-/', '', $entityId),
            'e-'.preg_replace('/^(ev|e)-/', '', $uid),
        ])));

        if ($entityType === 'activity' || str_starts_with($uid, 'act-')) {
            /** @var array<int, array<string, mixed>> $activities */
            $activities = $request->session()->get('sparc_v3.activities', []);
            $activities = array_values(array_filter(
                $activities,
                fn (array $act): bool => ! in_array($act['id'] ?? '', $idCandidates, true)
            ));
            $request->session()->put('sparc_v3.activities', $activities);

            self::flashToast(
                $request,
                'info',
                'Agenda Dihapus',
                'Agenda kelembagaan berhasil dihapus dari kalender.'
            );

            return back();
        }

        if (str_starts_with($uid, 'ev-') || str_starts_with($uid, 'e-')) {
            /** @var array<int, array<string, mixed>> $events */
            $events = $request->session()->get('sparc.calendar_events', []);
            $events = array_values(array_filter(
                $events,
                fn (array $ev): bool => ! in_array($ev['id'] ?? '', $idCandidates, true)
            ));
            $request->session()->put('sparc.calendar_events', $events);

            self::flashToast(
                $request,
                'info',
                'Jadwal Dihapus',
                'Jadwal publikasi berhasil dihapus dari kalender.'
            );

            return back();
        }

        // Production / Publication linked to ContentItem
        $cleanContentId = preg_replace('/^(prod|pub)-/', '', $entityId);
        $dbItem = ContentItem::where('id', $entityId)
            ->orWhere('content_id', $entityId)
            ->orWhere('id', $cleanContentId)
            ->orWhere('content_id', $cleanContentId)
            ->first();

        if ($dbItem) {
            $title = $dbItem->title;
            $dbItem->delete();

            $deleted = (array) $request->session()->get('sparc.deleted_planner_ids', []);
            $deleted[] = (string) $dbItem->id;
            $deleted[] = $dbItem->content_id;
            $request->session()->put('sparc.deleted_planner_ids', array_unique($deleted));

            self::flashToast(
                $request,
                'info',
                'Jadwal Konten Dihapus',
                sprintf('"%s" berhasil dihapus dari kalender dan dipindahkan ke Trash.', $title)
            );
        } else {
            /** @var array<int, array<string, mixed>> $items */
            $items = $request->session()->get('sparc_v3.content_items', []);
            $items = array_values(array_filter(
                $items,
                fn (array $item): bool => ($item['id'] ?? '') !== $entityId && ($item['contentId'] ?? '') !== $entityId
            ));
            $request->session()->put('sparc_v3.content_items', $items);

            self::flashToast(
                $request,
                'info',
                'Jadwal Dihapus',
                'Jadwal berhasil dihapus dari kalender.'
            );
        }

        return back();
    }

    /**
     * Toggle a pre-publication checklist item (`PATCH /publications/{id}/checklist`).
     */
    public function togglePublishChecklist(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['managePublishing']) {
            abort(403, 'Peran Anda tidak memiliki izin mengelola checklist publikasi.');
        }

        $validated = $request->validate([
            'key' => ['required', 'string'],
            'checked' => ['required', 'boolean'],
        ]);
        if ($validated['key'] === '__all__') {
            if (str_starts_with($id, 'pub-db-')) {
                $dbItem = ContentItem::find((int) substr($id, 7));
                if ($dbItem) {
                    $dbChecklists = $request->session()->get('sparc_v3.db_pub_checklists', []);
                    $checklist = $dbChecklists[$id] ?? self::defaultChecklistForPlatform((string) $dbItem->platform);
                    foreach ($checklist as $cIdx => $cItem) {
                        $checklist[$cIdx]['checked'] = $validated['checked'];
                    }
                    $dbChecklists[$id] = $checklist;
                    $request->session()->put('sparc_v3.db_pub_checklists', $dbChecklists);
                }

                return back();
            }

            /** @var array<int, array<string, mixed>> $pubs */
            $pubs = $request->session()->get('sparc_v3.publications', []);
            foreach ($pubs as $idx => $pub) {
                if (($pub['id'] ?? '') === $id) {
                    $checklist = is_array($pub['checklist'] ?? null) ? $pub['checklist'] : [];
                    foreach ($checklist as $cIdx => $cItem) {
                        $checklist[$cIdx]['checked'] = $validated['checked'];
                    }
                    $pubs[$idx]['checklist'] = $checklist;
                }
            }
            $request->session()->put('sparc_v3.publications', $pubs);

            return back();
        }

        if (str_starts_with($id, 'pub-db-')) {
            $dbItem = ContentItem::find((int) substr($id, 7));
            if ($dbItem) {
                /** @var array<string, array<int, array<string, mixed>>> $dbChecklists */
                $dbChecklists = $request->session()->get('sparc_v3.db_pub_checklists', []);
                $checklist = $dbChecklists[$id] ?? self::defaultChecklistForPlatform((string) $dbItem->platform);
                foreach ($checklist as $cIdx => $cItem) {
                    if (($cItem['key'] ?? '') === $validated['key']) {
                        $checklist[$cIdx]['checked'] = $validated['checked'];
                    }
                }
                $dbChecklists[$id] = $checklist;
                $request->session()->put('sparc_v3.db_pub_checklists', $dbChecklists);
            }

            return back();
        }

        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $request->session()->get('sparc_v3.publications', []);
        foreach ($pubs as $idx => $pub) {
            if (($pub['id'] ?? '') === $id) {
                $checklist = is_array($pub['checklist'] ?? null) ? $pub['checklist'] : [];
                foreach ($checklist as $cIdx => $cItem) {
                    if (($cItem['key'] ?? '') === $validated['key']) {
                        $checklist[$cIdx]['checked'] = $validated['checked'];
                    }
                }
                $pubs[$idx]['checklist'] = $checklist;
            }
        }
        $request->session()->put('sparc_v3.publications', $pubs);

        return back();
    }

    /**
     * Create a new channel publication slot (`POST /publications`).
     */
    public function storePublication(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['managePublishing']) {
            abort(403, 'Peran Anda tidak diizinkan membuat slot publikasi kanal.');
        }

        $validated = $request->validate(
            [
                'content_item_id' => ['required', 'string'],
                'platform' => ['required', 'string', 'in:instagram,tiktok,youtube,website,whatsapp,facebook'],
                'scheduled_at' => ['required', 'string'],
            ],
            [
                'content_item_id.required' => 'Pilih konten yang akan dijadwalkan tayang.',
                'scheduled_at.required' => 'Waktu jadwal publikasi wajib diisi.',
            ]
        );

        /** @var array<int, array<string, mixed>> $items */
        $items = $request->session()->get('sparc_v3.content_items', []);
        $matched = collect($items)->firstWhere('id', $validated['content_item_id']);
        $title = is_array($matched) ? (string) $matched['title'] : 'Konten Siap Tayang';
        $code = is_array($matched) ? (string) ($matched['contentId'] ?? 'SPARC-2026-0000') : 'SPARC-2026-0000';

        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $request->session()->get('sparc_v3.publications', []);
        array_unshift($pubs, [
            'id' => 'pub-'.Str::lower(Str::random(5)),
            'contentItemId' => $validated['content_item_id'],
            'contentId' => $code,
            'title' => $title,
            'platform' => $validated['platform'],
            'scheduledAt' => str_replace('T', ' ', $validated['scheduled_at']),
            'publishedActualAt' => null,
            'publishedUrl' => null,
            'picName' => $state['currentUser']['name'],
            'checklist' => self::defaultChecklistForPlatform($validated['platform']),
            'metrics' => null,
        ]);
        $request->session()->put('sparc_v3.publications', $pubs);

        self::flashToast(
            $request,
            'success',
            'Kanal Publikasi Ditambahkan',
            sprintf('Checklist pra-publikasi %s untuk %s siap dilengkapi.', ucfirst($validated['platform']), $code)
        );

        return back();
    }

    /**
     * Mark a publication slot as live (`POST /publications/{id}/publish`).
     */
    public function markPublished(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['managePublishing']) {
            abort(403, 'Peran Anda tidak diizinkan menandai konten telah tayang.');
        }

        $validated = $request->validate(
            [
                'published_url' => ['required', 'url', 'max:500'],
            ],
            [
                'published_url.required' => 'Tautan postingan tayang wajib diisi sebagai bukti publikasi.',
                'published_url.url' => 'Masukkan URL bukti tayang yang valid (diawali https://).',
            ]
        );

        if (str_starts_with($id, 'pub-db-')) {
            $dbItem = ContentItem::find((int) substr($id, 7));
            if ($dbItem) {
                /** @var array<string, array<int, array<string, mixed>>> $dbChecklists */
                $dbChecklists = $request->session()->get('sparc_v3.db_pub_checklists', []);
                $checklist = $dbChecklists[$id] ?? self::defaultChecklistForPlatform((string) $dbItem->platform);
                if (collect($checklist)->contains(fn (array $c): bool => empty($c['checked']))) {
                    throw ValidationException::withMessages([
                        'published_url' => 'Seluruh butir checklist pra-publikasi kanal wajib dicentang sebelum menandai tayang.',
                    ]);
                }

                $oldStatus = $dbItem->status;
                $dbItem->update([
                    'status' => 'published',
                    'published_url' => $validated['published_url'],
                ]);
                $dbItem->history()->create([
                    'from_status' => $oldStatus,
                    'to_status' => 'published',
                    'actor' => auth()->user()->name ?? ($state['currentUser']['name'] ?? 'Tim HUMAS'),
                    'note' => sprintf('Ditandai tayang secara manual (%s).', $validated['published_url']),
                ]);
                $haloService = app(HaloApuClientService::class);
                $haloService->linkPublishedUrlAndDeduplicate($dbItem, $validated['published_url']);
                $haloService->handlePublishedContent($dbItem, $validated['published_url'] ?? null);

                self::flashToast(
                    $request,
                    'success',
                    'Konten Ditandai Tayang',
                    sprintf('"%s" telah resmi tayang dan tercatat pada laporan distribusi.', $dbItem->title)
                );
            }

            return back();
        }

        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $request->session()->get('sparc_v3.publications', []);
        $contentItemId = null;
        $pubTitle = 'Konten';
        $pubCode = '';

        foreach ($pubs as $idx => $pub) {
            if (($pub['id'] ?? '') === $id) {
                $checklist = is_array($pub['checklist'] ?? null) ? $pub['checklist'] : [];
                $incomplete = collect($checklist)->contains(fn (array $c): bool => empty($c['checked']));
                if ($incomplete) {
                    throw ValidationException::withMessages([
                        'published_url' => 'Seluruh butir checklist pra-publikasi kanal wajib dicentang sebelum menandai tayang.',
                    ]);
                }

                $pubs[$idx]['publishedActualAt'] = self::TODAY.' '.now()->format('H:i');
                $pubs[$idx]['publishedUrl'] = $validated['published_url'];
                $contentItemId = (string) ($pub['contentItemId'] ?? '');
                $pubTitle = (string) ($pub['title'] ?? 'Konten');
                $pubCode = (string) ($pub['contentId'] ?? '');
            }
        }
        $request->session()->put('sparc_v3.publications', $pubs);

        if ($contentItemId) {
            $allPublishedForContent = ! collect($pubs)
                ->where('contentItemId', $contentItemId)
                ->contains(fn (array $p): bool => empty($p['publishedActualAt']));

            if ($allPublishedForContent) {
                /** @var array<int, array<string, mixed>> $items */
                $items = $request->session()->get('sparc_v3.content_items', []);
                foreach ($items as $idx => $item) {
                    if (($item['id'] ?? '') === $contentItemId) {
                        $items[$idx]['status'] = 'published';
                        $items[$idx]['publishedUrl'] = $validated['published_url'];
                    }
                }
                $request->session()->put('sparc_v3.content_items', $items);
            }
        }

        self::pushNotification(
            $request,
            'success',
            sprintf('%s Resmi Tayang', $pubCode ?: 'Publikasi'),
            sprintf('"%s" telah tayang. Ingat untuk mencatat metrik performa 3 hari pasca-publikasi.', $pubTitle),
            '/report'
        );

        self::flashToast(
            $request,
            'success',
            'Konten Ditandai Tayang',
            sprintf('"%s" telah resmi tayang dan tercatat pada laporan distribusi.', $pubTitle)
        );

        return back();
    }

    /**
     * Export complete 5-sheet styled OpenXML Excel (.xlsx) Performance Report (`GET /report/export-excel`).
     */
    public function exportReportExcel(Request $request, SparcExcelReportService $excelService): HttpResponse
    {
        $today = now()->toDateString();

        $validated = $request->validate([
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            'format' => ['nullable', 'in:all,reels,feed,carousel'],
            'platform' => ['nullable', 'string'],
            'layer' => ['nullable', 'string'],
        ]);

        $platformFilter = (string) ($validated['platform'] ?? $request->query('platform', 'all'));
        $activeLayer = (string) ($validated['layer'] ?? $request->query('layer', 'content'));
        $formatFilter = (string) ($validated['format'] ?? $request->query('format', 'all'));
        $dateFrom = $validated['date_from'] ?? null;
        $dateTo = $validated['date_to'] ?? null;

        $state = self::hydrateWorkspace($request, [
            'includeRelations' => false,
            'publishedLimit' => 2000,
            'dateFrom' => $dateFrom,
            'dateTo' => $dateTo,
            'platformFilter' => $platformFilter,
            'formatFilter' => $formatFilter,
        ]);

        $binary = $excelService->generateReportWorkbook([
            'today' => $today,
            'platformFilter' => $platformFilter,
            'formatFilter' => $formatFilter,
            'dateFrom' => $dateFrom,
            'dateTo' => $dateTo,
            'activeLayer' => $activeLayer,
            'publications' => $state['publications'],
            'contentItems' => $state['contentItems'],
            'team' => self::buildRealTeamWorkloadFromDb($state['team']),
            'instagramSettings' => $state['settings']['instagram'] ?? [],
            'youtubeSettings' => $state['settings']['youtube'] ?? self::resolveYouTubeSettingsPayload($request),
            'youtubeVideos' => self::queryYouTubeReportVideos($dateFrom, $dateTo),
        ]);
        if (! empty($dateFrom) || ! empty($dateTo)) {
            $filename = sprintf(
                'Laporan-Performa-SPARC-%s_sd_%s.xlsx',
                $dateFrom ?: 'awal',
                $dateTo ?: 'sekarang'
            );
        } else {
            $filename = sprintf('Laporan-Performa-SPARC-%s.xlsx', $today);
        }

        return response($binary, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => 'attachment; filename="'.$filename.'"',
            'Cache-Control' => 'max-age=0, no-cache, no-store, must-revalidate',
        ]);
    }

    /**
     * Download pre-populated Excel (.xlsx) template for batch metric import (`GET /report/template-excel`).
     */
    public function downloadReportTemplateExcel(Request $request, SparcExcelReportService $excelService): HttpResponse
    {
        $state = self::hydrateWorkspace($request);
        $today = now()->toDateString();

        $binary = $excelService->generateImportTemplateWorkbook($state['publications'], $today);
        $filename = sprintf('Template-Impor-Metrik-SPARC-%s.xlsx', $today);

        return response($binary, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => 'attachment; filename="'.$filename.'"',
            'Cache-Control' => 'max-age=0, no-cache, no-store, must-revalidate',
        ]);
    }

    /**
     * Store manual publication metrics (`POST /report/metrics`) preserving NULL != 0 semantics.
     */
    public function storeReportMetric(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['managePublishing']) {
            abort(403, 'Peran Anda tidak diizinkan menginput metrik performa.');
        }

        $validated = $request->validate(
            [
                'publication_id' => ['required', 'string'],
                'reach' => ['nullable', 'integer', 'min:0'],
                'impressions' => ['nullable', 'integer', 'min:0'],
                'views' => ['nullable', 'integer', 'min:0'],
                'likes' => ['nullable', 'integer', 'min:0'],
                'comments' => ['nullable', 'integer', 'min:0'],
                'shares' => ['nullable', 'integer', 'min:0'],
                'saves' => ['nullable', 'integer', 'min:0'],
                'clicks' => ['nullable', 'integer', 'min:0'],
            ],
            [
                'publication_id.required' => 'Pilih publikasi konten yang akan diinput metriknya.',
            ]
        );

        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $state['publications'];
        $targetTitle = 'Publikasi';

        $nullableMetric = static fn (array $data, string $key): ?int => isset($data[$key]) && $data[$key] !== ''
            ? (int) $data[$key]
            : null;

        foreach ($pubs as $idx => $pub) {
            if (($pub['id'] ?? '') === $validated['publication_id']) {
                $targetTitle = (string) ($pub['title'] ?? 'Publikasi');
                $newMetrics = [
                    'reach' => $nullableMetric($validated, 'reach'),
                    'impressions' => $nullableMetric($validated, 'impressions'),
                    'views' => $nullableMetric($validated, 'views'),
                    'likes' => $nullableMetric($validated, 'likes'),
                    'comments' => $nullableMetric($validated, 'comments'),
                    'shares' => $nullableMetric($validated, 'shares'),
                    'saves' => $nullableMetric($validated, 'saves'),
                    'clicks' => $nullableMetric($validated, 'clicks'),
                    'source' => 'manual',
                    'recordedAt' => self::TODAY.' '.now()->format('H:i'),
                ];
                $pubs[$idx]['metrics'] = $newMetrics;
                self::syncPublicationMetricsToDb($pub, $newMetrics);
            }
        }
        $request->session()->put('sparc_v3.publications', $pubs);

        self::flashToast(
            $request,
            'success',
            'Metrik Performa Tersimpan',
            sprintf('Data capaian "%s" berhasil diperbarui pada Performance Report.', $targetTitle)
        );

        return back();
    }

    /**
     * Parse and import Excel (.xlsx) or CSV/TSV performance rows (`POST /report/metrics/import-excel` & `/report/metrics/import-csv`).
     */
    public function importReportCsv(Request $request, SparcExcelReportService $excelService): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['managePublishing']) {
            abort(403, 'Peran Anda tidak diizinkan mengimpor data performa.');
        }

        $validated = $request->validate(
            [
                'excel_file' => ['nullable', 'file', 'max:10240'],
                'csv_text' => ['nullable', 'string'],
            ]
        );

        $hasFile = $request->hasFile('excel_file') && $request->file('excel_file')?->isValid();
        $csvText = trim((string) ($validated['csv_text'] ?? ''));

        if (! $hasFile && $csvText === '') {
            throw ValidationException::withMessages([
                'excel_file' => 'Pilih berkas Excel (.xlsx) atau tempelkan baris data dari tabel Excel.',
                'csv_text' => 'Pilih berkas Excel (.xlsx) atau tempelkan baris data dari tabel Excel.',
            ]);
        }

        try {
            $parsedRows = $hasFile
                ? $excelService->parseUploadedFile($request->file('excel_file'))
                : $excelService->parseTabularText($csvText);
        } catch (\Throwable $e) {
            throw ValidationException::withMessages([
                'excel_file' => $e->getMessage(),
                'csv_text' => $e->getMessage(),
            ]);
        }

        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $state['publications'];
        $sourceLabel = $hasFile ? 'excel' : 'csv';

        $matchedCount = 0;
        $skippedCount = 0;

        foreach ($parsedRows as $row) {
            $cId = trim((string) ($row['content_id'] ?? ''));
            $platform = strtolower(trim((string) ($row['platform'] ?? '')));

            if ($cId === '' || $platform === '') {
                $skippedCount++;

                continue;
            }

            $found = false;
            foreach ($pubs as $idx => $pub) {
                if (
                    strcasecmp((string) ($pub['contentId'] ?? ''), $cId) === 0
                    && strtolower((string) ($pub['platform'] ?? '')) === $platform
                ) {
                    $newMetrics = [
                        'reach' => $row['reach'],
                        'impressions' => $row['impressions'],
                        'views' => $row['views'],
                        'likes' => $row['likes'],
                        'comments' => $row['comments'],
                        'shares' => $row['shares'],
                        'saves' => $row['saves'],
                        'clicks' => $row['clicks'],
                        'source' => $sourceLabel,
                        'recordedAt' => self::TODAY.' '.now()->format('H:i'),
                    ];
                    $pubs[$idx]['metrics'] = $newMetrics;
                    self::syncPublicationMetricsToDb($pub, $newMetrics);
                    $found = true;
                    $matchedCount++;
                    break;
                }
            }

            if (! $found) {
                // Also check if a matching ContentItem exists in the workspace and auto-register its publication slot
                foreach ($state['contentItems'] as $cItem) {
                    if (strcasecmp((string) ($cItem['contentId'] ?? ''), $cId) === 0) {
                        $newMetrics = [
                            'reach' => $row['reach'],
                            'impressions' => $row['impressions'],
                            'views' => $row['views'],
                            'likes' => $row['likes'],
                            'comments' => $row['comments'],
                            'shares' => $row['shares'],
                            'saves' => $row['saves'],
                            'clicks' => $row['clicks'],
                            'source' => $sourceLabel,
                            'recordedAt' => self::TODAY.' '.now()->format('H:i'),
                        ];
                        $newPub = [
                            'id' => 'pub-excel-'.($cItem['id'] ?? Str::lower(Str::random(6))),
                            'contentItemId' => (string) ($cItem['id'] ?? ''),
                            'contentId' => (string) $cItem['contentId'],
                            'title' => (string) ($cItem['title'] ?? 'Konten Publikasi'),
                            'platform' => $platform !== '' ? $platform : strtolower((string) ($cItem['platform'] ?? 'instagram')),
                            'scheduledAt' => ((string) ($cItem['publishDate'] ?? self::TODAY)).' '.((string) ($cItem['publishTime'] ?? '10:00')),
                            'publishedActualAt' => self::TODAY.' '.now()->format('H:i'),
                            'publishedUrl' => $cItem['publishedUrl'] ?? null,
                            'picName' => (string) ($cItem['picName'] ?? 'Tim HUMAS'),
                            'checklist' => [],
                            'metrics' => $newMetrics,
                        ];
                        $pubs[] = $newPub;
                        self::syncPublicationMetricsToDb($newPub, $newMetrics);
                        $found = true;
                        $matchedCount++;
                        break;
                    }
                }
            }

            if (! $found) {
                $skippedCount++;
            }
        }

        $request->session()->put('sparc_v3.publications', $pubs);

        if ($matchedCount === 0) {
            $errorMsg = sprintf(
                'Tidak ada baris yang cocok dengan kombinasi Kode Konten + Platform (%d baris dilewati). Pastikan Kode Konten sesuai dengan daftar publikasi.',
                $skippedCount
            );
            throw ValidationException::withMessages([
                'excel_file' => $errorMsg,
                'csv_text' => $errorMsg,
            ]);
        }

        self::flashToast(
            $request,
            $skippedCount > 0 ? 'warning' : 'success',
            'Impor Data Excel Selesai',
            sprintf('%d publikasi berhasil diperbarui%s.', $matchedCount, $skippedCount > 0 ? ", {$skippedCount} baris dilewati" : '')
        );

        return back();
    }

    /**
     * Synchronize manual or Excel-imported publication metrics back to the database `content_items` row when present.
     *
     * @param  array<string, mixed>  $pub
     * @param  array<string, mixed>  $metrics
     */
    protected static function syncPublicationMetricsToDb(array $pub, array $metrics): void
    {
        if (! Schema::hasTable('content_items')) {
            return;
        }

        try {
            $contentId = (string) ($pub['contentId'] ?? '');
            $platform = strtolower((string) ($pub['platform'] ?? ''));
            if ($contentId === '') {
                return;
            }

            $item = ContentItem::query()
                ->where('content_id', $contentId)
                ->when($platform !== '', static fn ($q) => $q->whereRaw('LOWER(platform) = ?', [$platform]))
                ->first();

            if (! $item) {
                return;
            }

            $item->update([
                'reach' => $metrics['reach'] ?? $item->reach,
                'views' => $metrics['views'] ?? $item->views ?? 0,
                'likes' => $metrics['likes'] ?? $item->likes ?? 0,
                'comments_count' => $metrics['comments'] ?? $item->comments_count ?? 0,
                'shares' => $metrics['shares'] ?? $item->shares ?? 0,
                'saves' => $metrics['saves'] ?? $item->saves,
            ]);
        } catch (\Throwable) {
            // Non-blocking sync to database
        }
    }

    /**
     * Add a new visual asset to the catalog (`POST /assets`).
     */
    public function storeAsset(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['manageAssets']) {
            abort(403, 'Peran Anda tidak diizinkan mengunggah atau menambah katalog aset.');
        }

        $validated = $request->validate(
            [
                'title' => ['required', 'string', 'min:3', 'max:180'],
                'category' => ['required', 'string', 'in:foto,video,ilustrasi,template_desain,infografis,dokumen,offline,online'],
                'session' => ['nullable', 'string', 'max:80'],
                'external_url' => [
                    'required',
                    'string',
                    'max:500',
                    function ($attribute, $value, $fail) use ($request) {
                        $cat = (string) $request->input('category');
                        if ($cat === 'offline') {
                            return;
                        }
                        if (in_array($cat, ['foto', 'video', 'ilustrasi', 'template_desain', 'infografis', 'dokumen'], true)) {
                            if (! filter_var($value, FILTER_VALIDATE_URL)) {
                                $fail('Masukkan URL aset yang valid (diawali https://).');
                            }
                        }
                    },
                ],
                'tags' => ['nullable', 'string', 'max:250'],
                'content_id' => ['nullable', 'string', 'max:30'],
            ],
            [
                'title.required' => 'Judul aset visual wajib diisi.',
                'external_url.required' => 'Tautan sumber aset atau lokasi media penyimpanan wajib diisi.',
            ]
        );

        $tagList = array_values(array_filter(array_map(
            fn (string $t): string => trim($t),
            explode(',', (string) ($validated['tags'] ?? ''))
        )));

        $externalUrl = trim($validated['external_url']);
        if ($validated['category'] === 'online' && ! preg_match('#^https?://#i', $externalUrl) && str_contains($externalUrl, '.')) {
            $externalUrl = 'https://'.$externalUrl;
        }

        $dimensions = match ($validated['category']) {
            'offline' => 'Media Fisik (Flashdisk / HDD / SSD)',
            'online' => 'Cloud Storage / Tautan Online',
            'video' => '1080p / 4K Footage',
            default => '1080 × 1350 px',
        };

        /** @var array<int, array<string, mixed>> $assets */
        $assets = $request->session()->get('sparc_v3.assets', []);
        array_unshift($assets, [
            'id' => 'ast-'.Str::lower(Str::random(5)),
            'title' => $validated['title'],
            'category' => $validated['category'],
            'session' => ($validated['session'] ?? null) ? trim((string) $validated['session']) : null,
            'tags' => $tagList ?: ['humas', 'resmi'],
            'externalUrl' => $externalUrl,
            'thumbnailUrl' => self::deriveAssetThumbnailUrl($externalUrl),
            'contentId' => ($validated['content_id'] ?? null) ?: null,
            'uploadedBy' => $state['currentUser']['name'],
            'createdAt' => now()->format('d M Y'),
            'dimensions' => $dimensions,
        ]);
        $request->session()->put('sparc_v3.assets', $assets);
        $request->session()->put('sparc_v3.assets_touched', true);

        self::flashToast(
            $request,
            'success',
            'Aset Visual Ditambahkan',
            sprintf('"%s" kini tersedia di Katalog Aset Visual.', $validated['title'])
        );

        return back();
    }

    /**
     * Derive a direct image thumbnail or domain favicon from an external asset URL.
     */
    public static function deriveAssetThumbnailUrl(string $url): string
    {
        $clean = trim($url);

        // YouTube video thumbnail
        if (preg_match('/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/', $clean, $m)) {
            return "https://img.youtube.com/vi/{$m[1]}/hqdefault.jpg";
        }

        // Direct image URL (extension in path or query)
        $path = (string) (parse_url($clean, PHP_URL_PATH) ?? '');
        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        if (in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'], true)) {
            return $clean;
        }

        if (preg_match('/\.(jpg|jpeg|png|webp|gif|svg)($|\?)/i', $clean) ||
            preg_match('/(images\.unsplash\.com|images\.pexels\.com|i\.imgur\.com|res\.cloudinary\.com)/i', $clean)) {
            return $clean;
        }

        // Domain favicon fallback
        $host = parse_url($clean, PHP_URL_HOST);
        if ($host) {
            $domain = preg_replace('/^www\./', '', $host);

            return "https://www.google.com/s2/favicons?domain={$domain}&sz=128";
        }

        return '';
    }

    /**
     * Soft-delete a visual asset (`DELETE /assets/{id}`).
     */
    public function destroyAsset(Request $request, string $id): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['manageAssets']) {
            abort(403, 'Peran Anda tidak diizinkan menghapus aset visual.');
        }

        /** @var array<int, array<string, mixed>> $assets */
        $assets = $request->session()->get('sparc_v3.assets', []);
        $removedTitle = 'Aset Visual';
        $remaining = [];

        foreach ($assets as $asset) {
            if (($asset['id'] ?? '') === $id) {
                $removedTitle = (string) $asset['title'];
            } else {
                $remaining[] = $asset;
            }
        }
        $request->session()->put('sparc_v3.assets', $remaining);
        $request->session()->put('sparc_v3.assets_touched', true);

        /** @var array<int, array<string, mixed>> $trash */
        $trash = $request->session()->get('sparc.trash_items', []);
        array_unshift($trash, [
            'id' => 'trash-'.Str::lower(Str::random(5)),
            'sourceId' => $id,
            'type' => 'grid_slot',
            'title' => 'Aset: '.$removedTitle,
            'deletedAt' => 'Baru saja',
            'deletedBy' => $state['currentUser']['name'],
            'details' => 'Dihapus dari Katalog Aset Visual',
        ]);
        $request->session()->put('sparc.trash_items', $trash);

        self::flashToast($request, 'warning', 'Aset Dipindahkan ke Trash', sprintf('"%s" dapat dipulihkan dari menu Trash.', $removedTitle));

        return back();
    }

    /**
     * Invite a new member to HUMAS team (`POST /team/invite` — Admin & Manager only).
     */
    public function inviteTeamMember(Request $request): RedirectResponse
    {
        RbacService::ensureSeeded();
        $actor = $request->user();
        if (! $actor instanceof User || ! $actor->hasPermission('teams.manage')) {
            abort(403, 'Anda tidak memiliki izin mengundang anggota baru.');
        }

        $validated = $request->validate(
            [
                'name' => ['required', 'string', 'min:3', 'max:100'],
                'email' => ['required', 'email', 'max:150', 'unique:users,email'],
                'role' => ['nullable', 'string', Rule::exists('roles', 'slug')],
                'roles' => ['nullable', 'array'],
                'roles.*' => ['string', Rule::exists('roles', 'slug')],
                'role_ids' => ['nullable', 'array'],
                'role_ids.*' => ['integer', Rule::exists('roles', 'id')],
                'password' => ['nullable', 'string', 'min:6', 'max:100'],
            ],
            [
                'name.required' => 'Nama lengkap anggota wajib diisi.',
                'email.required' => 'Alamat email kedinasan wajib diisi.',
                'email.email' => 'Format email tidak valid.',
                'email.unique' => 'Alamat email ini sudah terdaftar sebagai personel.',
            ]
        );

        $roleIds = [];
        $roleSlugs = [];
        if (! empty($validated['role_ids'])) {
            $roles = Role::query()->whereIn('id', $validated['role_ids'])->get();
            $roleIds = $roles->pluck('id')->map(static fn ($id): int => (int) $id)->all();
            $roleSlugs = $roles->pluck('slug')->map(static fn ($s): string => (string) $s)->all();
        } else {
            $requestedSlugs = ! empty($validated['roles'])
                ? array_values(array_unique($validated['roles']))
                : [$validated['role'] ?? 'creator'];
            if (! empty($validated['role']) && ! in_array($validated['role'], $requestedSlugs, true)) {
                array_unshift($requestedSlugs, $validated['role']);
            }
            $roles = Role::query()->whereIn('slug', $requestedSlugs)->get();
            $roleIds = $roles->pluck('id')->map(static fn ($id): int => (int) $id)->all();
            $roleSlugs = $roles->pluck('slug')->map(static fn ($s): string => (string) $s)->all();
        }

        Gate::authorize('inviteWithRoles', [User::class, $roleSlugs]);

        $primaryRole = $validated['role'] ?? ($roleSlugs[0] ?? 'creator');
        $rawPassword = ! empty($validated['password']) ? $validated['password'] : Str::random(12);

        $newUser = User::create([
            'name' => $validated['name'],
            'email' => $validated['email'],
            'password' => Hash::make($rawPassword),
            'role' => $primaryRole,
            'primary_role' => $primaryRole,
            'capacity_hours' => 30,
            'avatar' => 'https://ui-avatars.com/api/?name='.urlencode($validated['name']).'&background=1546D8&color=fff&size=128&bold=true',
        ]);

        if (! empty($roleIds)) {
            $newUser->syncRbacRoles($roleIds, $primaryRole);
        }

        self::flashToast(
            $request,
            'success',
            'Personel Berhasil Ditambahkan',
            sprintf('Akun personel untuk %s (%s) telah resmi aktif di database SPARC.', $validated['name'], $validated['email'])
        );

        return back();
    }

    /**
     * Update a team member's role (`PATCH /team/{id}/role`).
     */
    public function updateTeamMemberRole(Request $request, string $id): RedirectResponse
    {
        RbacService::ensureSeeded();
        $user = User::findOrFail($id);

        $validated = $request->validate([
            'role' => ['nullable', 'string', Rule::exists('roles', 'slug')],
            'role_ids' => ['nullable', 'array', 'min:1'],
            'role_ids.*' => ['integer', Rule::exists('roles', 'id')],
            'primary_role' => ['nullable', 'string', Rule::exists('roles', 'slug')],
        ]);

        $roleIds = [];
        $primarySlug = null;

        if (! empty($validated['role_ids'])) {
            $roles = Role::query()->whereIn('id', $validated['role_ids'])->orderByDesc('level')->get();
            $roleIds = $roles->pluck('id')->map(static fn ($rid): int => (int) $rid)->all();
            $primarySlug = $validated['primary_role'] ?? $validated['role'] ?? ($roles->first()?->slug);
        } elseif (! empty($validated['role'])) {
            $role = Role::query()->where('slug', $validated['role'])->firstOrFail();
            $roleIds = [(int) $role->id];
            $primarySlug = (string) $role->slug;
        } else {
            throw ValidationException::withMessages([
                'role' => 'Pilih minimal satu peran untuk anggota.',
            ]);
        }

        Gate::authorize('updateRole', [$user, $roleIds]);

        $user->syncRbacRoles($roleIds, $primarySlug);
        $label = $user->primaryRoleLabel();

        self::flashToast(
            $request,
            'success',
            'Peran Diperbarui',
            sprintf('Peran %s berhasil diubah ke %s.', $user->name, $label)
        );

        return back();
    }

    /**
     * Remove a member from HUMAS team (`DELETE /team/{id}`).
     */
    public function destroyTeamMember(Request $request, string $id): RedirectResponse
    {
        $user = User::findOrFail($id);
        Gate::authorize('deleteMember', $user);

        $name = $user->name;
        $user->delete();
        RbacService::flushCache();

        self::flashToast(
            $request,
            'info',
            'Personel Dihapus',
            sprintf('%s telah dihapus dari direktori tim HUMAS.', $name)
        );

        return back();
    }

    /**
     * Update SPARC v3 system configuration (`PATCH /settings` — Admin only).
     */
    public function updateSettings(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! $state['can']['manageSettings']) {
            abort(403, 'Hanya Administrator yang dapat menyimpan pengaturan sistem.');
        }

        $validated = $request->validate(
            [
                'monthly_content_target' => ['required', 'integer', 'min:1', 'max:500'],
                'working_hours_start' => ['required', 'date_format:H:i'],
                'working_hours_end' => ['required', 'date_format:H:i'],
                'polling_interval_seconds' => ['required', 'integer', 'min:15', 'max:120'],
            ],
            [
                'monthly_content_target.min' => 'Target konten bulanan minimal 1 konten.',
            ]
        );

        /** @var array<string, mixed> $settings */
        $settings = $request->session()->get('sparc_v3.settings', []);
        $settings['monthlyContentTarget'] = (int) $validated['monthly_content_target'];
        $settings['workingHoursStart'] = $validated['working_hours_start'];
        $settings['workingHoursEnd'] = $validated['working_hours_end'];
        $settings['pollingIntervalSeconds'] = (int) $validated['polling_interval_seconds'];
        $request->session()->put('sparc_v3.settings', $settings);

        self::flashToast($request, 'success', 'Konfigurasi Sistem Disimpan', 'Parameter operasional SPARC v3 telah diperbarui.');

        return back();
    }

    /**
     * Trigger manual HALO APU ticket sync (`POST /settings/haloapu/sync`).
     */
    public function syncHaloApu(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator atau pengelola integrasi yang dapat menjalankan sinkronisasi manual HALO APU.');
        }

        $start = microtime(true);
        try {
            $count = app(HaloApuClientService::class)->syncTickets();
            $latency = (int) round((microtime(true) - $start) * 1000);
            $status = 'success';
            $note = "Sinkronisasi manual berhasil. {$count} tiket diperbarui.";
            self::flashToast($request, 'success', 'Sinkronisasi HALO APU Berhasil', $note);
        } catch (\RuntimeException $e) {
            $latency = (int) round((microtime(true) - $start) * 1000);
            $status = 'error';
            $note = $e->getMessage();
            self::flashToast($request, 'error', 'Sinkronisasi Gagal', $e->getMessage());
            $count = 0;
        } catch (\Throwable $e) {
            report($e);
            $latency = (int) round((microtime(true) - $start) * 1000);
            $status = 'error';
            $note = 'Gagal menghubungi layanan HaloAPU. Periksa URL dan koneksi jaringan.';
            self::flashToast($request, 'error', 'Sinkronisasi Gagal', $note);
            $count = 0;
        }

        if (Schema::hasTable('haloapu_sync_logs')) {
            HaloApuSyncLog::create([
                'direction' => 'manual_pull',
                'event_type' => 'sync',
                'status' => $status,
                'fetched_count' => $count,
                'latency_ms' => $latency,
                'note' => $note,
            ]);
        }

        $settings = $request->session()->get('sparc_v3.settings', []);
        $logs = is_array($settings['haloApuLogs'] ?? null) ? $settings['haloApuLogs'] : [];
        array_unshift($logs, [
            'id' => 'sync-'.Str::lower(Str::random(5)),
            'timestamp' => now()->format('d M Y H:i:s'),
            'status' => $status === 'success' ? 'success' : 'error',
            'fetched' => $count,
            'latencyMs' => $latency,
            'note' => $note,
        ]);
        $settings['haloApuLogs'] = array_slice($logs, 0, 20);
        $settings['lastSyncAt'] = 'Baru saja ('.now()->format('H:i').' WIB)';
        $request->session()->put('sparc_v3.settings', $settings);

        self::pushNotification(
            $request,
            'info',
            'Sinkronisasi HALO APU',
            $note,
            '/incoming'
        );

        return back();
    }

    /**
     * Synchronize Humas admin accounts from HaloAPU into SPARC users (`POST /settings/haloapu/sync-accounts`).
     */
    public function syncHaloApuAccounts(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! (($state['can']['manageSettings'] ?? false) || ($state['can']['manageIntegrations'] ?? false) || ($state['can']['inviteTeam'] ?? false))) {
            abort(403, 'Hanya Administrator atau pengelola tim yang dapat menyinkronkan akun HUMAS HaloAPU.');
        }

        try {
            $summary = app(HaloApuClientService::class)->syncHumasAccounts();
            $note = sprintf(
                'Sinkronisasi akun HUMAS selesai: %d akun baru, %d diperbarui (%d diproses).',
                $summary['created'],
                $summary['updated'],
                $summary['total']
            );
            self::flashToast($request, 'success', 'Sinkronisasi Akun HUMAS Berhasil', $note);
            self::pushNotification($request, 'info', 'Sinkronisasi Akun HUMAS', $note, '/team');
        } catch (\RuntimeException $e) {
            self::flashToast($request, 'error', 'Sinkronisasi Akun Gagal', $e->getMessage());
        } catch (\Throwable $e) {
            report($e);
            self::flashToast($request, 'error', 'Sinkronisasi Akun Gagal', 'Gagal mengambil daftar akun HUMAS dari HaloAPU.');
        }

        return back();
    }

    public function testHaloApuConnection(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Akses ditolak.');
        }

        $res = app(HaloApuClientService::class)->testConnection();
        if ($res['success']) {
            self::flashToast($request, 'success', 'Koneksi HaloAPU Berhasil', $res['message']);
        } else {
            self::flashToast($request, 'error', 'Koneksi HaloAPU Gagal', $res['message']);
        }

        return back();
    }

    public function updateHaloApuSettings(UpdateHaloApuSettingsRequest $request): RedirectResponse
    {
        $validated = $request->validated();

        $conn = HaloApuConnection::current();
        $isEnabled = $request->has('is_enabled') ? $request->boolean('is_enabled') : true;
        $baseUrl = ! empty($validated['base_url']) ? rtrim((string) $validated['base_url'], '/') : $conn->base_url;

        $updates = [
            'is_enabled' => $isEnabled,
            'base_url' => $baseUrl,
            'auto_solve_on_publish' => $request->boolean('auto_solve_on_publish', $conn->auto_solve_on_publish ?? true),
        ];

        if ($request->boolean('clear_api_token')) {
            $updates['api_token'] = null;
        } elseif (! empty($validated['api_token']) && ! str_starts_with(trim((string) $validated['api_token']), '••••')) {
            $updates['api_token'] = trim((string) $validated['api_token']);
        }

        if ($request->boolean('clear_webhook_secret')) {
            $updates['webhook_secret'] = null;
        } elseif (! empty($validated['webhook_secret']) && ! str_starts_with(trim((string) $validated['webhook_secret']), '••••')) {
            $updates['webhook_secret'] = trim((string) $validated['webhook_secret']);
        }

        $conn->update($updates);

        self::flashToast(
            $request,
            'success',
            'Pengaturan HaloAPU Disimpan',
            $isEnabled ? 'Konfigurasi integrasi berhasil diperbarui.' : 'Integrasi HaloAPU telah dinonaktifkan.'
        );

        return back();
    }

    /**
     * AI provider payload for the Settings page (no secrets exposed).
     */
    public static function resolveAiSettingsPayload(): array
    {
        if (! Schema::hasTable('ai_settings')) {
            $provider = AiSetting::PROVIDER_GEMINI;
            $apiKey = (string) config('prism.providers.gemini.api_key');

            return [
                'provider' => $provider,
                'base_url' => '',
                'resolved_base_url' => (string) config('prism.providers.gemini.url'),
                'model' => (string) config('services.gemini.model'),
                'embedding_model' => (string) config('services.gemini.embedding_model'),
                'has_api_key' => filled($apiKey),
                'key_source' => filled($apiKey) ? 'env' : 'none',
            ];
        }

        $setting = AiSetting::current();

        return [
            'provider' => $setting->provider ?: AiSetting::PROVIDER_GEMINI,
            'base_url' => (string) ($setting->base_url ?? ''),
            'resolved_base_url' => $setting->resolvedBaseUrl(),
            'model' => (string) ($setting->model ?: config('services.gemini.model')),
            'embedding_model' => (string) ($setting->embedding_model ?: config('services.gemini.embedding_model')),
            'has_api_key' => $setting->resolvedApiKey() !== '',
            'key_source' => filled($setting->api_key) ? 'database' : (filled(config('prism.providers.'.($setting->provider ?: AiSetting::PROVIDER_GEMINI).'.api_key')) ? 'env' : 'none'),
        ];
    }

    public static function resolveHaloApuSettingsPayload(): array
    {
        if (! Schema::hasTable('haloapu_connections')) {
            return [
                'isEnabled' => false,
                'baseUrl' => '',
                'hasApiToken' => false,
                'hasWebhookSecret' => false,
                'autoSolveOnPublish' => true,
                'lastSyncAt' => 'Belum pernah',
                'lastStatus' => 'disconnected',
            ];
        }

        $conn = HaloApuConnection::current();

        return [
            'isEnabled' => (bool) $conn->is_enabled,
            'baseUrl' => (string) ($conn->base_url ?? ''),
            'hasApiToken' => filled($conn->api_token),
            'hasWebhookSecret' => filled($conn->webhook_secret),
            'autoSolveOnPublish' => (bool) ($conn->auto_solve_on_publish ?? true),
            'lastSyncAt' => $conn->last_synced_at ? $conn->last_synced_at->format('d M Y, H:i').' WIB' : 'Belum pernah',
            'lastStatus' => (string) ($conn->last_status ?? 'disconnected'),
        ];
    }

    /**
     * Non-secret operational Instagram payload for non-admin reporting/publishing/calendar views.
     *
     * @return array<string, mixed>
     */
    public static function resolveOperationalInstagramPayload(Request $request): array
    {
        $service = new InstagramGraphService;
        $session = $request->hasSession() ? $request->session() : null;
        $sessionIg = $session ? (array) $session->get('sparc_v3.settings.instagram', []) : [];

        $conn = null;
        if (Schema::hasTable('instagram_connections')) {
            try {
                $conn = InstagramConnection::current();
            } catch (\Throwable) {
                $conn = null;
            }
        }

        $connected = ! empty($conn?->connected) || ! empty($sessionIg['connected']);
        $grantedScopes = is_array($conn?->granted_scopes) && ! empty($conn->granted_scopes)
            ? array_values($conn->granted_scopes)
            : [];
        $requestedScopes = is_array($conn?->requested_scopes) && ! empty($conn->requested_scopes)
            ? array_values($conn->requested_scopes)
            : $service->resolveRequestedScopes();
        $effectiveScopesForCap = ! empty($grantedScopes)
            ? $grantedScopes
            : ($connected ? $requestedScopes : []);
        $accountInsights = is_array($conn?->account_insights) ? $conn->account_insights : [];
        $bestPostingHours = is_array($accountInsights['best_posting_hours'] ?? null) && ! empty($accountInsights['best_posting_hours'])
            ? $accountInsights['best_posting_hours']
            : ['11:30 WIB', '16:30 WIB', '19:30 WIB'];

        $tokenDaysRemaining = null;
        if ($conn?->token_expires_at) {
            $tokenDaysRemaining = max(0, (int) now()->diffInDays($conn->token_expires_at, false));
        }

        return [
            'connected' => $connected,
            'username' => (string) ($conn?->username ?: ($sessionIg['username'] ?? '')),
            'name' => (string) ($conn?->name ?: ($sessionIg['name'] ?? '')),
            'biography' => $conn?->biography,
            'website' => $conn?->website,
            'profilePictureUrl' => $conn?->profile_picture_url,
            'followersCount' => $conn?->followers_count,
            'followsCount' => $conn?->follows_count,
            'mediaCount' => $conn?->media_count,
            'pageName' => (string) ($conn?->page_name ?: ($sessionIg['page_name'] ?? '')),
            'tokenExpiresAt' => $conn?->token_expires_at?->format('d M Y, H:i').' WIB',
            'tokenDaysRemaining' => $tokenDaysRemaining,
            'lastSyncedAt' => $conn?->last_synced_at?->format('d M Y, H:i').' WIB',
            'grantedScopes' => $grantedScopes,
            'requestedScopes' => $requestedScopes,
            'capabilities' => InstagramGraphService::mapCapabilitiesFromScopes($effectiveScopesForCap),
            'accountInsights' => $accountInsights,
            'bestPostingHours' => $bestPostingHours,
            'adsData' => is_array($conn?->ads_data) ? $conn->ads_data : null,
            'demographicsData' => is_array($conn?->demographics_data) ? $conn->demographics_data : null,
            'storiesData' => is_array($conn?->stories_data) ? $conn->stories_data : [],
            'mentionsData' => is_array($conn?->mentions_data) ? $conn->mentions_data : null,
        ];
    }

    /**
     * Resolve Instagram settings payload with masked secrets and token expiry data.
     *
     * @return array<string, mixed>
     */
    public static function resolveInstagramSettingsPayload(Request $request): array
    {
        $service = new InstagramGraphService;
        $appCreds = $service->resolveAppCredentials();
        $session = $request->session();
        $sessionIg = $session->get('sparc_v3.settings.instagram', []);

        $conn = null;
        if (Schema::hasTable('instagram_connections')) {
            try {
                $conn = InstagramConnection::current();
            } catch (\Throwable) {
                // Ignore DB errors during bootstrap
            }
        }

        $appId = ! empty($conn?->app_id) ? (string) $conn->app_id : (string) $appCreds['app_id'];
        $appSecret = ! empty($conn?->app_secret) ? (string) $conn->app_secret : (string) $appCreds['app_secret'];
        $redirectUri = (string) $appCreds['redirect_uri'];
        $oauthReady = ! empty($appId) && ! empty($appSecret);

        $accountId = (string) ($conn?->account_id ?: ($sessionIg['account_id'] ?? $sessionIg['accountId'] ?? config('services.instagram.account_id', '')));
        $rawAccessToken = (string) ($conn?->access_token ?: ($sessionIg['access_token'] ?? $sessionIg['accessToken'] ?? config('services.instagram.access_token', '')));

        $connected = ! empty($conn?->connected) || ! empty($sessionIg['connected']);
        $username = (string) ($conn?->username ?: ($sessionIg['username'] ?? ''));
        $name = (string) ($conn?->name ?: ($sessionIg['name'] ?? ''));
        $pageName = (string) ($conn?->page_name ?: ($sessionIg['page_name'] ?? ''));

        $lastTestedAt = $conn?->last_tested_at?->format('d M Y, H:i').' WIB';
        if (empty($conn?->last_tested_at)) {
            $lastTestedAt = (string) ($sessionIg['lastTestedAt'] ?? '');
        }

        $lastSyncedAt = $conn?->last_synced_at?->format('d M Y, H:i').' WIB';

        $tokenExpiresAt = $conn?->token_expires_at?->format('d M Y, H:i').' WIB';
        $tokenDaysRemaining = null;
        if ($conn?->token_expires_at) {
            $tokenDaysRemaining = max(0, (int) now()->diffInDays($conn->token_expires_at, false));
        }

        $candidateAccounts = collect($conn?->candidate_accounts ?? ($sessionIg['candidate_accounts'] ?? []))
            ->map(fn (array $acc): array => [
                'accountId' => (string) ($acc['account_id'] ?? ''),
                'username' => (string) ($acc['username'] ?? ''),
                'name' => (string) ($acc['name'] ?? ''),
                'pageId' => (string) ($acc['page_id'] ?? ''),
                'pageName' => (string) ($acc['page_name'] ?? ''),
            ])->values()->all();

        $grantedScopes = is_array($conn?->granted_scopes) && ! empty($conn->granted_scopes)
            ? array_values($conn->granted_scopes)
            : [];
        $requestedScopes = is_array($conn?->requested_scopes) && ! empty($conn->requested_scopes)
            ? array_values($conn->requested_scopes)
            : $service->resolveRequestedScopes();
        $effectiveScopesForCap = ! empty($grantedScopes)
            ? $grantedScopes
            : ($connected ? $requestedScopes : []);
        $accountInsights = is_array($conn?->account_insights) ? $conn->account_insights : [];
        $bestPostingHours = is_array($accountInsights['best_posting_hours'] ?? null) && ! empty($accountInsights['best_posting_hours'])
            ? $accountInsights['best_posting_hours']
            : ['11:30 WIB', '16:30 WIB', '19:30 WIB'];

        return [
            'appId' => $appId,
            'hasAppSecret' => ! empty($appSecret),
            'redirectUri' => $redirectUri,
            'oauthReady' => $oauthReady,
            'accountId' => $accountId,
            'account_id' => $accountId,
            'accessToken' => $rawAccessToken !== '' ? '••••••••' : '',
            'hasAccessToken' => $rawAccessToken !== '',
            'connected' => $connected,
            'username' => $username,
            'name' => $name,
            'biography' => $conn?->biography,
            'website' => $conn?->website,
            'profilePictureUrl' => $conn?->profile_picture_url,
            'followersCount' => $conn?->followers_count,
            'followsCount' => $conn?->follows_count,
            'mediaCount' => $conn?->media_count,
            'pageName' => $pageName,
            'tokenExpiresAt' => $tokenExpiresAt,
            'tokenDaysRemaining' => $tokenDaysRemaining,
            'tokenRefreshedAt' => $conn?->token_refreshed_at?->format('d M Y, H:i').' WIB',
            'lastTestedAt' => $lastTestedAt,
            'lastSyncedAt' => $lastSyncedAt,
            'candidateAccounts' => $candidateAccounts,
            'grantedScopes' => $grantedScopes,
            'requestedScopes' => $requestedScopes,
            'capabilities' => InstagramGraphService::mapCapabilitiesFromScopes($effectiveScopesForCap),
            'accountInsights' => $accountInsights,
            'bestPostingHours' => $bestPostingHours,
            'rateLimitUsage' => is_array($conn?->rate_limit_usage) ? $conn->rate_limit_usage : null,
            'syncLogs' => is_array($conn?->sync_logs) ? $conn->sync_logs : [],
            'adsData' => is_array($conn?->ads_data) ? $conn->ads_data : null,
            'demographicsData' => is_array($conn?->demographics_data) ? $conn->demographics_data : null,
            'storiesData' => is_array($conn?->stories_data) ? $conn->stories_data : [],
            'mentionsData' => is_array($conn?->mentions_data) ? $conn->mentions_data : null,
        ];
    }

    /**
     * Lightweight YouTube connection summary for shared Inertia props and Dashboard status strip.
     *
     * @return array<string, mixed>
     */
    public static function resolveLightweightYouTubeStatus(Request $request): array
    {
        if ($request->isMethodSafe() && $request->attributes->has('_sparc_light_yt_status')) {
            /** @var array<string, mixed> $cachedYt */
            $cachedYt = $request->attributes->get('_sparc_light_yt_status');

            return $cachedYt;
        }

        $conn = null;
        if (self::hasTableCached($request, 'youtube_connections')) {
            try {
                $conn = YouTubeConnection::current();
            } catch (\Throwable) {
                $conn = null;
            }
        }

        $connected = (bool) ($conn?->connected);
        $grantedScopes = is_array($conn?->granted_scopes) && ! empty($conn->granted_scopes)
            ? array_values($conn->granted_scopes)
            : [];
        $requestedScopes = is_array($conn?->requested_scopes) && ! empty($conn->requested_scopes)
            ? array_values($conn->requested_scopes)
            : ($connected ? (new YouTubeApiService)->resolveRequestedScopes() : []);
        $effectiveScopes = ! empty($grantedScopes) ? $grantedScopes : ($connected ? $requestedScopes : []);

        $status = [
            'connected' => $connected,
            'channelId' => (string) ($conn?->channel_id ?? ''),
            'channelTitle' => (string) ($conn?->channel_title ?? ''),
            'customUrl' => (string) ($conn?->custom_url ?? ''),
            'thumbnailUrl' => $conn?->thumbnail_url,
            'subscriberCount' => $conn?->subscriber_count,
            'viewCount' => $conn?->view_count,
            'videoCount' => $conn?->video_count,
            'lastSyncedAt' => $conn?->last_synced_at ? $conn->last_synced_at->format('d M Y, H:i').' WIB' : null,
            'capabilities' => YouTubeApiService::mapCapabilitiesFromScopes($effectiveScopes),
            'channelInsights' => is_array($conn?->channel_insights) ? $conn->channel_insights : [],
        ];

        if ($request->isMethodSafe()) {
            $request->attributes->set('_sparc_light_yt_status', $status);
        }

        return $status;
    }

    /**
     * Resolve full YouTube OAuth settings & analytics payload with masked secrets.
     *
     * @return array<string, mixed>
     */
    public static function resolveYouTubeSettingsPayload(Request $request): array
    {
        $service = new YouTubeApiService;
        $conn = null;
        if (Schema::hasTable('youtube_connections')) {
            try {
                $conn = YouTubeConnection::current();
            } catch (\Throwable) {
                $conn = null;
            }
        }

        $envClientId = trim((string) config('services.youtube.client_id', ''));
        $envSecret = trim((string) config('services.youtube.client_secret', ''));
        $hasClientId = $envClientId !== '';
        $hasClientSecret = $envSecret !== '';

        $redirectUri = $service->resolveRedirectUri();
        $oauthReady = $hasClientId && $hasClientSecret;

        $connected = (bool) ($conn?->connected);
        $grantedScopes = is_array($conn?->granted_scopes) && ! empty($conn->granted_scopes)
            ? array_values($conn->granted_scopes)
            : [];
        $requestedScopes = is_array($conn?->requested_scopes) && ! empty($conn->requested_scopes)
            ? array_values($conn->requested_scopes)
            : $service->resolveRequestedScopes();
        $effectiveScopes = ! empty($grantedScopes) ? $grantedScopes : ($connected ? $requestedScopes : []);

        $candidateChannels = collect($conn?->candidate_channels ?? [])
            ->filter(static fn ($ch): bool => is_array($ch))
            ->map(static fn (array $ch): array => [
                'channelId' => (string) ($ch['channelId'] ?? ''),
                'title' => (string) ($ch['title'] ?? ''),
                'customUrl' => (string) ($ch['customUrl'] ?? ''),
                'thumbnailUrl' => (string) ($ch['thumbnailUrl'] ?? ''),
                'subscriberCount' => $ch['subscriberCount'] ?? null,
                'videoCount' => $ch['videoCount'] ?? null,
            ])
            ->values()
            ->all();

        return [
            'hasClientId' => $hasClientId,
            'hasClientSecret' => $hasClientSecret,
            'redirectUri' => $redirectUri,
            'oauthReady' => $oauthReady,
            'hasAccessToken' => ! empty($conn?->access_token),
            'hasRefreshToken' => ! empty($conn?->refresh_token),
            'connected' => $connected,
            'channelId' => (string) ($conn?->channel_id ?? ''),
            'channelTitle' => (string) ($conn?->channel_title ?? ''),
            'customUrl' => (string) ($conn?->custom_url ?? ''),
            'description' => $conn?->description,
            'thumbnailUrl' => $conn?->thumbnail_url,
            'channelPublishedAt' => $conn?->channel_published_at?->toDateString(),
            'subscriberCount' => $conn?->subscriber_count,
            'viewCount' => $conn?->view_count,
            'videoCount' => $conn?->video_count,
            'tokenExpiresAt' => $conn?->token_expires_at ? $conn->token_expires_at->format('d M Y, H:i').' WIB' : null,
            'tokenRefreshedAt' => $conn?->token_refreshed_at ? $conn->token_refreshed_at->format('d M Y, H:i').' WIB' : null,
            'lastTestedAt' => $conn?->last_tested_at ? $conn->last_tested_at->format('d M Y, H:i').' WIB' : null,
            'lastSyncedAt' => $conn?->last_synced_at ? $conn->last_synced_at->format('d M Y, H:i').' WIB' : null,
            'candidateChannels' => $candidateChannels,
            'grantedScopes' => $grantedScopes,
            'requestedScopes' => $requestedScopes,
            'capabilities' => YouTubeApiService::mapCapabilitiesFromScopes($effectiveScopes),
            'channelInsights' => is_array($conn?->channel_insights) ? $conn->channel_insights : [],
            'demographicsData' => is_array($conn?->demographics_data) ? $conn->demographics_data : null,
            'trafficSourcesData' => is_array($conn?->traffic_sources_data) ? $conn->traffic_sources_data : null,
            'extendedAnalyticsData' => is_array($conn?->extended_analytics_data) ? $conn->extended_analytics_data : null,
            'playlistsData' => is_array($conn?->playlists_data) ? $conn->playlists_data : null,
            'quotaUsage' => is_array($conn?->quota_usage) ? $conn->quota_usage : null,
            'syncLogs' => is_array($conn?->sync_logs) ? $conn->sync_logs : [],
        ];
    }

    /**
     * Update Instagram Graph API credentials & App ID/Secret (`PATCH /settings/instagram`).
     */
    public function updateInstagramSettings(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang memiliki akses mengubah pengaturan integrasi.');
        }

        $validated = $request->validate([
            'app_id' => ['nullable', 'string', 'max:100'],
            'app_secret' => ['nullable', 'string', 'max:255'],
            'account_id' => ['nullable', 'string', 'max:100'],
            'access_token' => ['nullable', 'string', 'max:1500'],
            'requested_scopes' => ['nullable', 'array'],
            'requested_scopes.*' => ['string', 'max:80'],
        ]);

        $conn = InstagramConnection::current();
        $updates = [];

        if ($request->has('requested_scopes') && is_array($validated['requested_scopes'] ?? null)) {
            $base = ['instagram_basic', 'pages_show_list', 'pages_read_engagement'];
            $updates['requested_scopes'] = array_values(array_unique(array_merge($base, $validated['requested_scopes'])));
        }

        if ($request->has('app_id')) {
            $updates['app_id'] = trim((string) $validated['app_id']) ?: null;
        }

        if ($request->has('app_secret')) {
            $secret = trim((string) $validated['app_secret']);
            if ($secret !== '' && ! str_starts_with($secret, '••••')) {
                $updates['app_secret'] = $secret;
            }
        }

        $targetAccountId = $conn->account_id;
        if ($request->has('account_id')) {
            $accId = trim((string) $validated['account_id']);
            $updates['account_id'] = $accId ?: null;
            $targetAccountId = $accId;
        }

        $newRawToken = null;
        if ($request->has('access_token')) {
            $tokenInput = trim((string) $validated['access_token']);
            if ($tokenInput !== '' && ! str_starts_with($tokenInput, '••••')) {
                $newRawToken = $tokenInput;
            }
        }

        if ($newRawToken !== null) {
            $service = new InstagramGraphService($targetAccountId, $newRawToken);
            $exchangeRes = $service->exchangeManualTokenForLongLived($newRawToken);
            $effectiveToken = $exchangeRes['access_token'];

            $updates['access_token'] = $effectiveToken;
            if (isset($exchangeRes['expires_in'])) {
                $updates['token_expires_at'] = now()->addSeconds($exchangeRes['expires_in']);
            }

            // Auto-test connection on manual token save
            $testService = new InstagramGraphService($targetAccountId, $effectiveToken);
            $testRes = $testService->testConnection();

            if ($testRes['success'] ?? false) {
                $updates['connected'] = true;
                $updates['username'] = (string) ($testRes['data']['username'] ?? ($testRes['data']['name'] ?? 'instagram_user'));
                $updates['name'] = (string) ($testRes['data']['name'] ?? ($conn->name ?? ''));
                $updates['account_id'] = (string) ($testRes['data']['id'] ?? $targetAccountId);
                if (isset($testRes['data']['biography'])) {
                    $updates['biography'] = $testRes['data']['biography'];
                }
                if (isset($testRes['data']['profile_picture_url'])) {
                    $updates['profile_picture_url'] = $testRes['data']['profile_picture_url'];
                }
                if (isset($testRes['data']['followers_count'])) {
                    $updates['followers_count'] = (int) $testRes['data']['followers_count'];
                }
                if (isset($testRes['data']['media_count'])) {
                    $updates['media_count'] = (int) $testRes['data']['media_count'];
                }
                $updates['last_tested_at'] = now();
                $updates['connected_by'] = auth()->id();
            } else {
                $updates['connected'] = false;
            }
        }

        if (! empty($updates)) {
            $conn->update($updates);
        }

        if ($newRawToken !== null && ($updates['connected'] ?? false)) {
            (new InstagramGraphService($conn->account_id, $conn->access_token))->inspectTokenPermissions($conn->access_token);
        }

        // Sync non-secret connection status to session for backwards compatibility
        $fresh = $conn->fresh();
        $session = $request->session();
        $sessionIg = [
            'account_id' => $fresh->account_id,
            'connected' => $fresh->connected,
            'username' => $fresh->username,
            'lastTestedAt' => $fresh->last_tested_at?->format('d M Y, H:i').' WIB',
        ];
        $session->put('sparc_v3.settings.instagram', $sessionIg);

        self::flashToast($request, 'success', 'Kredensial Meta Disimpan', 'Pengaturan integrasi Instagram Graph API telah diperbarui.');

        return back();
    }

    /**
     * Test Instagram Business Account connection (`POST /settings/instagram/test`).
     */
    public function testInstagramConnection(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang memiliki akses menguji integrasi.');
        }

        $conn = InstagramConnection::current();

        $accountId = $request->input('account_id') ? trim((string) $request->input('account_id')) : $conn->account_id;
        $accessToken = $request->input('access_token') ? trim((string) $request->input('access_token')) : null;
        if (empty($accessToken) || str_starts_with($accessToken, '••••')) {
            $accessToken = $conn->access_token;
        }

        $service = new InstagramGraphService($accountId, $accessToken);
        $res = $service->testConnection();

        if ($res['success'] ?? false) {
            $username = (string) ($res['data']['username'] ?? ($res['data']['name'] ?? 'instagram_user'));
            $resolvedId = (string) ($res['data']['id'] ?? $accountId);
            $wasPage = ! empty($res['data']['resolved_from_page']);

            $conn->update([
                'connected' => true,
                'username' => $username,
                'name' => (string) ($res['data']['name'] ?? ($conn->name ?? '')),
                'biography' => $res['data']['biography'] ?? $conn->biography,
                'profile_picture_url' => $res['data']['profile_picture_url'] ?? $conn->profile_picture_url,
                'followers_count' => isset($res['data']['followers_count']) ? (int) $res['data']['followers_count'] : $conn->followers_count,
                'media_count' => isset($res['data']['media_count']) ? (int) $res['data']['media_count'] : $conn->media_count,
                'account_id' => $resolvedId,
                'last_tested_at' => now(),
                'connected_by' => auth()->id(),
            ]);

            $service->inspectTokenPermissions($accessToken);

            // Sync non-secret connection status to session
            $request->session()->put('sparc_v3.settings.instagram', [
                'account_id' => $resolvedId,
                'connected' => true,
                'username' => $username,
                'lastTestedAt' => now()->format('d M Y, H:i').' WIB',
            ]);

            self::flashToast(
                $request,
                'success',
                'Koneksi Instagram Berhasil!',
                $wasPage
                    ? sprintf('Terhubung ke akun @%s (ID Instagram otomatis disinkronkan dari Halaman Facebook).', $username)
                    : sprintf('Terhubung ke akun @%s.', $username)
            );
        } else {
            $conn->update(['connected' => false]);
            $request->session()->put('sparc_v3.settings.instagram.connected', false);

            self::flashToast(
                $request,
                'error',
                'Koneksi Instagram Gagal',
                $res['error'] ?? 'Gagal memverifikasi akun ke Meta Graph API.'
            );
        }

        return back();
    }

    /**
     * Redirect to Meta Facebook Login dialog (`GET /settings/instagram/oauth/redirect`).
     */
    public function redirectToInstagramOAuth(Request $request): Response|RedirectResponse|\Symfony\Component\HttpFoundation\Response
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang memiliki akses menghubungkan integrasi.');
        }

        $service = new InstagramGraphService;
        if (! $service->hasAppCredentials()) {
            self::flashToast($request, 'error', 'Meta App Belum Dikonfigurasi', 'Masukkan Meta App ID dan App Secret terlebih dahulu sebelum menggunakan Facebook Login.');

            return to_route('settings.index');
        }

        $oauthState = Str::random(40);
        $request->session()->put('sparc_v3.ig_oauth_state', $oauthState);

        return Inertia::location($service->getOAuthRedirectUrl($oauthState));
    }

    /**
     * Handle OAuth callback from Meta (`GET /settings/instagram/oauth/callback`).
     */
    public function handleInstagramOAuthCallback(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang dapat memproses otorisasi Meta.');
        }

        if ($request->filled('error')) {
            self::flashToast(
                $request,
                'error',
                'Otorisasi Facebook Dibatalkan',
                (string) $request->query('error_description', 'Proses otorisasi Facebook tidak diselesaikan.')
            );

            return to_route('settings.index');
        }

        $savedState = $request->session()->pull('sparc_v3.ig_oauth_state');
        $incomingState = (string) $request->query('state');
        $code = (string) $request->query('code');

        if (empty($savedState) || ! hash_equals($savedState, $incomingState) || empty($code)) {
            self::flashToast(
                $request,
                'error',
                'Sesi Otorisasi Tidak Valid',
                'Sesi otorisasi Facebook kedaluwarsa atau tidak valid. Silakan coba klik tombol Hubungkan kembali.'
            );

            return to_route('settings.index');
        }

        $service = new InstagramGraphService;
        $tokenRes = $service->exchangeCodeForLongLivedToken($code);

        if (! ($tokenRes['success'] ?? false) || empty($tokenRes['access_token'])) {
            self::flashToast(
                $request,
                'error',
                'Gagal Menukar Token Meta',
                $tokenRes['error'] ?? 'Gagal mendapatkan token akses dari server Meta.'
            );

            return to_route('settings.index');
        }

        $longLivedUserToken = $tokenRes['access_token'];
        $expiresIn = $tokenRes['expires_in'] ?? 5184000;

        $accountsRes = $service->discoverInstagramAccounts($longLivedUserToken);

        if (! ($accountsRes['success'] ?? false) || empty($accountsRes['accounts'])) {
            self::flashToast(
                $request,
                'error',
                'Akun Instagram Tidak Ditemukan',
                $accountsRes['error'] ?? 'Tidak ada akun Instagram Bisnis yang terhubung pada Halaman Facebook Anda.'
            );

            return to_route('settings.index');
        }

        $accounts = $accountsRes['accounts'];
        $conn = InstagramConnection::current();

        if (count($accounts) === 1) {
            // Exactly 1 account: auto-connect!
            $chosen = $accounts[0];
            $conn->update([
                'account_id' => $chosen['account_id'],
                'username' => $chosen['username'],
                'name' => $chosen['name'],
                'biography' => $chosen['biography'] ?? $conn->biography,
                'profile_picture_url' => $chosen['profile_picture_url'] ?? $conn->profile_picture_url,
                'followers_count' => $chosen['followers_count'] ?? $conn->followers_count,
                'media_count' => $chosen['media_count'] ?? $conn->media_count,
                'page_id' => $chosen['page_id'],
                'page_name' => $chosen['page_name'],
                'access_token' => $chosen['page_access_token'] ?: $longLivedUserToken,
                'user_access_token' => $longLivedUserToken,
                'candidate_accounts' => $accounts,
                'token_expires_at' => now()->addSeconds($expiresIn),
                'connected' => true,
                'last_tested_at' => now(),
                'connected_by' => auth()->id(),
            ]);

            $service->inspectTokenPermissions($longLivedUserToken);

            $request->session()->put('sparc_v3.settings.instagram', [
                'account_id' => $chosen['account_id'],
                'connected' => true,
                'username' => $chosen['username'],
                'lastTestedAt' => now()->format('d M Y, H:i').' WIB',
            ]);

            self::flashToast(
                $request,
                'success',
                'Instagram Terhubung!',
                sprintf('Berhasil terhubung otomatis ke akun @%s via Facebook Login.', $chosen['username'])
            );
        } else {
            // Multi-account: save user token and candidates, prompt user to select
            $conn->update([
                'user_access_token' => $longLivedUserToken,
                'candidate_accounts' => $accounts,
                'token_expires_at' => now()->addSeconds($expiresIn),
                'connected_by' => auth()->id(),
            ]);

            self::flashToast(
                $request,
                'info',
                'Pilih Akun Instagram',
                sprintf('Ditemukan %d akun Instagram Bisnis. Silakan pilih akun yang ingin digunakan SPARC di bawah.', count($accounts))
            );
        }

        return to_route('settings.index');
    }

    /**
     * Select active Instagram Business account from discovered candidate accounts (`POST /settings/instagram/select-account`).
     */
    public function selectInstagramAccount(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang dapat memilih akun integrasi.');
        }

        $validated = $request->validate([
            'account_id' => ['required', 'string'],
        ]);

        $conn = InstagramConnection::current();
        $candidates = $conn->candidate_accounts ?? [];
        $chosen = collect($candidates)->firstWhere('account_id', $validated['account_id']);

        if (! $chosen) {
            self::flashToast($request, 'error', 'Akun Tidak Ditemukan', 'Akun yang dipilih tidak ada dalam daftar kandidat otorisasi.');

            return back();
        }

        $token = $chosen['page_access_token'] ?? $conn->user_access_token;

        $conn->update([
            'account_id' => (string) $chosen['account_id'],
            'username' => (string) ($chosen['username'] ?? ''),
            'name' => (string) ($chosen['name'] ?? ''),
            'page_id' => (string) ($chosen['page_id'] ?? ''),
            'page_name' => (string) ($chosen['page_name'] ?? ''),
            'access_token' => (string) $token,
            'ads_data' => null,
            'account_insights' => null,
            'demographics_data' => null,
            'stories_data' => null,
            'mentions_data' => null,
            'connected' => true,
            'last_tested_at' => now(),
            'connected_by' => auth()->id(),
        ]);

        if (! empty($conn->user_access_token)) {
            (new InstagramGraphService)->inspectTokenPermissions((string) $conn->user_access_token);
        }
        $request->session()->put('sparc_v3.settings.instagram', [
            'account_id' => (string) $chosen['account_id'],
            'connected' => true,
            'username' => (string) ($chosen['username'] ?? ''),
            'lastTestedAt' => now()->format('d M Y, H:i').' WIB',
        ]);

        self::flashToast(
            $request,
            'success',
            'Akun Aktif Diperbarui',
            sprintf('SPARC kini terhubung ke akun Instagram @%s.', $chosen['username'] ?? $chosen['account_id'])
        );

        return back();
    }

    /**
     * Disconnect active Instagram connection (`DELETE /settings/instagram/disconnect`).
     */
    public function disconnectInstagram(Request $request): RedirectResponse
    {
        $state = self::hydrateWorkspace($request);
        if (! ($state['can']['manageSettings'] || ($state['can']['manageIntegrations'] ?? false))) {
            abort(403, 'Hanya Administrator yang memiliki akses memutuskan integrasi.');
        }

        $conn = InstagramConnection::current();
        $conn->update([
            'account_id' => null,
            'username' => null,
            'name' => null,
            'page_id' => null,
            'page_name' => null,
            'access_token' => null,
            'user_access_token' => null,
            'candidate_accounts' => null,
            'granted_scopes' => null,
            'ads_data' => null,
            'account_insights' => null,
            'demographics_data' => null,
            'stories_data' => null,
            'mentions_data' => null,
            'token_expires_at' => null,
            'connected' => false,
        ]);

        $request->session()->forget('sparc_v3.settings.instagram');

        self::flashToast(
            $request,
            'info',
            'Integrasi Diputuskan',
            'Koneksi akun Instagram telah diputuskan dari SPARC Workspace.'
        );

        return back();
    }

    /**
     * Push a new persistent notification into the workspace store.
     */
    public static function pushNotification(
        Request $request,
        string $type,
        string $title,
        string $message,
        string $actionUrl = '/'
    ): void {
        if (! $request->hasSession()) {
            return;
        }

        /** @var array<int, array<string, mixed>> $notifications */
        $notifications = $request->session()->get('sparc_v3.notifications', []);
        array_unshift($notifications, [
            'id' => 'ntf-'.(string) Str::uuid(),
            'type' => $type,
            'title' => $title,
            'message' => $message,
            'actionUrl' => $actionUrl,
            'createdAt' => now()->toIso8601String(),
            'timeLabel' => 'Baru saja',
            'readAt' => null,
        ]);

        $request->session()->put('sparc_v3.notifications', array_slice($notifications, 0, 50));
    }

    /**
     * Push a global notification from stateless endpoints (e.g., HaloAPU webhooks) for delivery via polling/Inertia.
     */
    public static function pushSystemNotification(
        string $type,
        string $title,
        string $message,
        string $actionUrl = '/'
    ): void {
        /** @var array<int, array<string, mixed>> $globalNotifications */
        $globalNotifications = Cache::get('sparc_v3.global_notifications', []);
        array_unshift($globalNotifications, [
            'id' => 'ntf-'.(string) Str::uuid(),
            'type' => $type,
            'title' => $title,
            'message' => $message,
            'actionUrl' => $actionUrl,
            'createdAt' => now()->toIso8601String(),
            'timeLabel' => 'Baru saja',
            'readAt' => null,
        ]);

        Cache::put('sparc_v3.global_notifications', array_slice($globalNotifications, 0, 30), now()->addDays(7));
    }

    /**
     * Import any unseen cached global notifications into the active browser session once per user session.
     */
    public static function syncGlobalNotificationsIntoSession(Request $request): void
    {
        if (! $request->hasSession()) {
            return;
        }

        /** @var array<int, array<string, mixed>> $globalNotifications */
        $globalNotifications = Cache::get('sparc_v3.global_notifications', []);
        if ($globalNotifications === []) {
            return;
        }

        $session = $request->session();
        /** @var array<int, string> $seenIds */
        $seenIds = $session->get('sparc_v3.seen_global_notif_ids', []);
        $seenLookup = array_flip($seenIds);

        $unseen = [];
        foreach ($globalNotifications as $notif) {
            $notifId = (string) ($notif['id'] ?? '');
            if ($notifId === '' || isset($seenLookup[$notifId])) {
                continue;
            }
            $unseen[] = $notif;
            $seenIds[] = $notifId;
        }

        if ($unseen === []) {
            return;
        }

        /** @var array<int, array<string, mixed>> $sessionNotifications */
        $sessionNotifications = $session->get('sparc_v3.notifications', []);
        $merged = array_merge($unseen, $sessionNotifications);

        $session->put('sparc_v3.notifications', array_slice($merged, 0, 50));
        $session->put('sparc_v3.seen_global_notif_ids', array_slice(array_values(array_unique($seenIds)), -100));
    }

    /**
     * Flash a transient single-source toast notification.
     */
    public static function flashToast(Request $request, string $type, string $title, ?string $message = null): void
    {
        $request->session()->flash('toast', [
            'id' => (string) Str::uuid(),
            'type' => $type,
            'title' => $title,
            'message' => $message,
        ]);
    }

    /**
     * Ensure a publication record exists when content moves to `ready_to_publish`.
     */
    protected function ensurePublicationSlotExists(Request $request, string $contentItemId, string $code, string $title): void
    {
        /** @var array<int, array<string, mixed>> $pubs */
        $pubs = $request->session()->get('sparc_v3.publications', []);
        $exists = collect($pubs)->contains(fn (array $p): bool => ($p['contentItemId'] ?? '') === $contentItemId);
        if ($exists) {
            return;
        }

        /** @var array<int, array<string, mixed>> $items */
        $items = $request->session()->get('sparc_v3.content_items', []);
        $matched = collect($items)->firstWhere('id', $contentItemId);
        $platform = is_array($matched) ? (string) ($matched['platform'] ?? 'instagram') : 'instagram';
        $schedDate = is_array($matched) ? (string) ($matched['publishDate'] ?? '2026-10-29') : '2026-10-29';

        array_unshift($pubs, [
            'id' => 'pub-'.Str::lower(Str::random(5)),
            'contentItemId' => $contentItemId,
            'contentId' => $code ?: 'SPARC-2026-0009',
            'title' => $title,
            'platform' => in_array($platform, ['instagram', 'tiktok', 'youtube', 'website', 'whatsapp', 'facebook'], true) ? $platform : 'instagram',
            'scheduledAt' => $schedDate.' 10:00',
            'publishedActualAt' => null,
            'publishedUrl' => null,
            'picName' => (string) ($request->user()?->name ?? 'Tim HUMAS'),
            'checklist' => self::defaultChecklistForPlatform($platform),
            'metrics' => null,
        ]);
        $request->session()->put('sparc_v3.publications', $pubs);
    }

    /**
     * Default channel checklist items matching SPARC v3 Step 9.
     *
     * @return array<int, array{key: string, label: string, checked: bool}>
     */
    public static function defaultChecklistForPlatform(string $platform): array
    {
        return match (strtolower($platform)) {
            'tiktok' => [
                ['key' => 'caption', 'label' => 'Copywriting singkat & hook teks 3 detik pertama', 'checked' => false],
                ['key' => 'hashtag', 'label' => 'Tagar relevan & kata kunci pencarian TikTok', 'checked' => false],
                ['key' => 'cta', 'label' => 'Ajakan tindak lanjut (Call to Action) jelas', 'checked' => false],
                ['key' => 'thumbnail', 'label' => 'Cover frame vertikal 9:16 terbaca di profil', 'checked' => false],
                ['key' => 'sound', 'label' => 'Lisensi audio / voiceover jernih bebas klaim', 'checked' => false],
            ],
            'youtube' => [
                ['key' => 'judul', 'label' => 'Judul informatif sesuai pedoman redaksi (maks 70 karakter)', 'checked' => false],
                ['key' => 'deskripsi', 'label' => 'Deskripsi lengkap beserta timestamp & tautan resmi', 'checked' => false],
                ['key' => 'thumbnail', 'label' => 'Thumbnail 16:9 kontras tinggi terpasang', 'checked' => false],
                ['key' => 'tag', 'label' => 'Metadata tag & taksonomi topik terisi', 'checked' => false],
                ['key' => 'playlist', 'label' => 'Dimasukkan ke playlist program terkait', 'checked' => false],
            ],
            'website' => [
                ['key' => 'judul_artikel', 'label' => 'Judul rilis berita telah disunting redaktur', 'checked' => false],
                ['key' => 'meta_description', 'label' => 'Meta description SEO (150-160 karakter) terisi', 'checked' => false],
                ['key' => 'featured_image', 'label' => 'Foto utama beserta alt-text aksesibilitas', 'checked' => false],
                ['key' => 'internal_link', 'label' => 'Tautan rujukan layanan publik berfungsi', 'checked' => false],
            ],
            'whatsapp' => [
                ['key' => 'pesan', 'label' => 'Format pesan siaran ringkas & bebas salah ketik', 'checked' => false],
                ['key' => 'link_preview', 'label' => 'Pratinjau tautan (OpenGraph) tampil rapi', 'checked' => false],
                ['key' => 'target_grup', 'label' => 'Daftar kanal/grup tujuan telah diverifikasi', 'checked' => false],
            ],
            'facebook' => [
                ['key' => 'caption', 'label' => 'Salinan narasi & informasi layanan publik jelas', 'checked' => false],
                ['key' => 'visual', 'label' => 'Gambar/video berkualitas tinggi & rasio sesuai Page', 'checked' => false],
                ['key' => 'link_preview', 'label' => 'Tautan rujukan & OpenGraph tampil rapi', 'checked' => false],
            ],
            default => [
                ['key' => 'caption', 'label' => 'Caption final sesuai EYD & pedoman komunikasi publik', 'checked' => false],
                ['key' => 'hashtag', 'label' => 'Tagar kelembagaan & pilar konten lengkap', 'checked' => false],
                ['key' => 'cta', 'label' => 'Call to Action & informasi kanal pengaduan jelas', 'checked' => false],
                ['key' => 'thumbnail', 'label' => 'Cover rasio 4:5 / 9:16 selaras pada grid profil', 'checked' => false],
                ['key' => 'mention', 'label' => 'Tag akun unit kerja terkait & lokasi terverifikasi', 'checked' => false],
            ],
        };
    }

    /**
     * Initial coherent operational HUMAS seed data for SPARC v3.
     *
     * @return array<string, mixed>
     */
    public static function defaultSeed(): array
    {
        return [
            'content_items' => [],
            'activities' => [],
            'publications' => [],
            'assets' => self::defaultSeedAssets(),
            'settings' => [
                'monthlyContentTarget' => 24,
                'workingHoursStart' => '08:00',
                'workingHoursEnd' => '17:00',
                'pollingIntervalSeconds' => 30,
                'lastSyncAt' => 'Belum pernah',
                'tokenHealthy' => true,
                'platforms' => [
                    ['key' => 'instagram', 'label' => 'Instagram Resmi'],
                    ['key' => 'tiktok', 'label' => 'TikTok Resmi'],
                    ['key' => 'youtube', 'label' => 'YouTube Kanal Utama'],
                    ['key' => 'facebook', 'label' => 'Facebook Page Resmi'],
                    ['key' => 'website', 'label' => 'Portal Berita Website'],
                    ['key' => 'whatsapp', 'label' => 'Siaran WhatsApp Publik'],
                ],
                'haloApuLogs' => [],
            ],
            'notifications' => [],
        ];
    }

    /**
     * Default visual assets seeded for HUMAS catalog.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function defaultSeedAssets(): array
    {
        return [
            [
                'id' => 'ast-raw01',
                'title' => 'Master Footage Liputan 4K Hari Keterbukaan Informasi Publik',
                'category' => 'offline',
                'session' => 'Sesi 1 (Pembukaan & Pleno)',
                'tags' => ['footage', 'liputan', 'raw', 'offline', 'harddisk'],
                'externalUrl' => 'Harddisk Eksternal Humas 01 (Folder: RAW_2026/KIP)',
                'thumbnailUrl' => '',
                'contentId' => null,
                'uploadedBy' => 'Fauzi Arif Suhada',
                'createdAt' => '25 Okt 2026',
                'dimensions' => 'Media Fisik (HDD 2TB)',
            ],
            [
                'id' => 'ast-cld02',
                'title' => 'Folder Shared Drive Dokumentasi Video Humas Q3-Q4',
                'category' => 'online',
                'session' => 'Sesi Dokumentasi Tahunan',
                'tags' => ['drive', 'cloud', 'arsip', 'online'],
                'externalUrl' => 'https://drive.google.com/drive/folders/humas-dokumentasi-2026',
                'thumbnailUrl' => 'https://www.google.com/s2/favicons?domain=drive.google.com&sz=128',
                'contentId' => null,
                'uploadedBy' => 'Fitri Ana Wulandari',
                'createdAt' => '26 Okt 2026',
                'dimensions' => 'Cloud Storage (Google Drive)',
            ],
            [
                'id' => 'ast-tpl03',
                'title' => 'Master Template Feed & Carousel Instagram SPARC 2026',
                'category' => 'template_desain',
                'tags' => ['template', 'canva', 'feed', 'carousel'],
                'externalUrl' => 'https://www.canva.com/design/DAFxxxxx/view',
                'thumbnailUrl' => 'https://www.google.com/s2/favicons?domain=canva.com&sz=128',
                'contentId' => null,
                'uploadedBy' => 'Fauzi Arif Suhada',
                'createdAt' => '27 Okt 2026',
                'dimensions' => '1080 × 1350 px',
            ],
        ];
    }
}
