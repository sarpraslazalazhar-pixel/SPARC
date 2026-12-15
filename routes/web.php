<?php

use App\Http\Controllers\AiAnalysisController;
use App\Http\Controllers\AiSettingsController;
use App\Http\Controllers\Auth\AuthenticatedSessionController;
use App\Http\Controllers\ContentPillarController;
use App\Http\Controllers\HaloApuOperationsController;
use App\Http\Controllers\InstagramOperationsController;
use App\Http\Controllers\IntegrationController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\RoleController;
use App\Http\Controllers\TeamController;
use App\Http\Controllers\TeamMemberController;
use App\Http\Controllers\TraceApuController;
use App\Http\Controllers\TrendsController;
use App\Http\Controllers\WorkspaceActionController;
use App\Http\Controllers\WorkspaceV3Controller;
use App\Http\Controllers\YouTubeOperationsController;
use App\Services\TrendFinderService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

// =========================================================================
// 0. AUTHENTICATION — Login & Session Management
// =========================================================================
Route::middleware('guest')->group(function () {
    Route::get('/login', [AuthenticatedSessionController::class, 'create'])->name('login');
    Route::post('/login', [AuthenticatedSessionController::class, 'store'])->name('login.store');
});

Route::post('/logout', [AuthenticatedSessionController::class, 'destroy'])->name('logout');

Route::middleware('auth')->group(function () {
    // =====================================================================
    // 1. OVERVIEW — Dashboard HUMAS & Incoming HALO APU
    // =====================================================================
    Route::get('/', [WorkspaceV3Controller::class, 'dashboard'])->middleware('permission:content.view')->name('dashboard');
    Route::get('/dashboard', [WorkspaceV3Controller::class, 'dashboard'])->middleware('permission:content.view')->name('dashboard.alias');

    Route::get('/incoming', function (Request $request) {
        WorkspaceV3Controller::resolveAuthContextData($request);

        return Inertia::render('Incoming/Index', [
            'tickets' => WorkspaceV3Controller::defaultIncomingTickets($request),
            'ticketOverrides' => $request->session()->get('sparc.ticket_overrides', []),
        ]);
    })->middleware('permission:content.view')->name('incoming.index');

    Route::middleware('permission:tickets.manage')->group(function () {
        Route::post('/incoming/{id}/convert', [WorkspaceActionController::class, 'convertIncomingTicket'])
            ->name('incoming.convert');
        Route::post('/incoming/{id}/convert-db', [HaloApuOperationsController::class, 'convertTicket'])->name('incoming.convert.db');
        Route::post('/incoming/{id}/ignore', [HaloApuOperationsController::class, 'ignoreTicket'])->name('incoming.ignore');
        Route::post('/incoming/{id}/reply', [HaloApuOperationsController::class, 'replyTicket'])->name('incoming.reply');
        Route::patch('/incoming/{id}/remote-status', [HaloApuOperationsController::class, 'updateRemoteStatus'])->name('incoming.remoteStatus');
        Route::post('/incoming/{id}/deliver', [HaloApuOperationsController::class, 'deliverResult'])->name('incoming.deliver');
        Route::get('/incoming/{id}/attachments/{attachmentId}/proxy', [HaloApuOperationsController::class, 'proxyAttachment'])->name('incoming.attachment.proxy');
    });
    Route::post('/incoming/{id}/attachments/{attachmentId}/save-asset', [HaloApuOperationsController::class, 'saveAttachmentToAssets'])
        ->middleware('permission:tickets.manage|assets.manage')
        ->name('incoming.attachment.saveAsset');

    // =====================================================================
    // 2. CONTENT WORKFLOW — Content Plan, Production Board (Kanban) & Calendar
    // =====================================================================
    Route::get('/content', [WorkspaceV3Controller::class, 'contentPlan'])->middleware('permission:content.view')->name('content.index');
    Route::post('/content', [WorkspaceV3Controller::class, 'storeContent'])->middleware('permission:content.create|content.edit')->name('content.store');
    Route::post('/content/bulk', [WorkspaceV3Controller::class, 'bulkUpdateContent'])->middleware('permission:content.bulk_edit')->name('content.bulk');
    Route::patch('/content/reorder', [WorkspaceV3Controller::class, 'reorderContent'])->name('content.reorder');
    Route::get('/content/{id}/detail', [WorkspaceV3Controller::class, 'showContentDetail'])->middleware('permission:content.view')->name('content.detail');
    Route::patch('/content/{id}', [WorkspaceV3Controller::class, 'updateContent'])->middleware('permission:content.edit')->name('content.update');
    Route::patch('/content/{id}/status', [WorkspaceV3Controller::class, 'updateContentStatus'])->name('content.status');
    Route::post('/content/{id}/duplicate', [WorkspaceV3Controller::class, 'duplicateContent'])->middleware('permission:content.edit')->name('content.duplicate');
    Route::delete('/content/{id}', [WorkspaceV3Controller::class, 'destroyContent'])->middleware('permission:content.delete|content.edit')->name('content.destroy');
    Route::post('/content/{id}/comments', [WorkspaceV3Controller::class, 'storeComment'])->middleware('permission:tasks.manage')->name('content.comments.store');
    Route::post('/content/{id}/sync-instagram', [WorkspaceV3Controller::class, 'syncInstagramContentMetric'])->middleware('permission:content.edit|publishing.manage')->name('content.syncInstagram');
    Route::get('/content/instagram/recent-media', [WorkspaceV3Controller::class, 'getRecentInstagramMedia'])->middleware('permission:content.view')->name('content.recentInstagramMedia');
    Route::post('/content/instagram/sync-all', [WorkspaceV3Controller::class, 'syncAllInstagramMetrics'])->middleware('permission:content.edit|publishing.manage')->name('content.syncAllInstagram');
    Route::post('/content/instagram/sync-batch', [WorkspaceV3Controller::class, 'syncInstagramBatch'])->middleware('permission:content.edit|publishing.manage')->name('content.syncBatchInstagram');
    Route::post('/content/instagram/sync-insights-batch', [WorkspaceV3Controller::class, 'syncInstagramInsightsBatch'])->middleware('permission:content.edit|publishing.manage')->name('content.syncInsightsBatchInstagram');
    Route::post('/content/{id}/sync-youtube', [YouTubeOperationsController::class, 'syncSingleContent'])->middleware('permission:content.edit|publishing.manage')->name('content.syncYoutube');
    Route::post('/content/youtube/sync-batch', [YouTubeOperationsController::class, 'syncBatch'])->middleware('permission:content.edit|publishing.manage')->name('content.syncBatchYoutube');
    Route::post('/content/youtube/sync-analytics-batch', [YouTubeOperationsController::class, 'syncAnalyticsBatch'])->middleware('permission:content.edit|publishing.manage')->name('content.syncAnalyticsBatchYoutube');

    Route::post('/tasks', [WorkspaceV3Controller::class, 'storeTask'])->middleware('permission:tasks.manage')->name('tasks.store');
    Route::patch('/tasks/{id}/status', [WorkspaceV3Controller::class, 'toggleTaskStatus'])->middleware('permission:tasks.manage')->name('tasks.status');

    Route::get('/planner', [WorkspaceV3Controller::class, 'productionBoard'])->middleware('permission:content.view')->name('planner.index');
    Route::post('/planner/items', [WorkspaceActionController::class, 'storePlannerItem'])->middleware('permission:content.create|content.edit')->name('planner.items.store');
    Route::put('/planner/items/{id}', [WorkspaceActionController::class, 'updatePlannerItem'])->middleware('permission:content.edit')->name('planner.items.update');
    Route::patch('/planner/items/{id}/status', [WorkspaceActionController::class, 'updatePlannerStatus'])->middleware('permission:content.edit|content.approve|content.publish')->name('planner.items.status');
    Route::delete('/planner/items/{id}', [WorkspaceActionController::class, 'destroyPlannerItem'])->middleware('permission:content.delete|content.edit')->name('planner.items.destroy');

    Route::get('/calendar', [WorkspaceV3Controller::class, 'calendar'])->middleware('permission:content.view')->name('calendar.index');
    Route::post('/calendar/events', [WorkspaceActionController::class, 'storeCalendarEvent'])->middleware('permission:content.edit|activities.manage')->name('calendar.events.store');
    Route::post('/calendar/activities', [WorkspaceV3Controller::class, 'storeActivity'])->middleware('permission:activities.manage')->name('calendar.activities.store');
    Route::patch('/calendar/reschedule', [WorkspaceV3Controller::class, 'rescheduleCalendarItem'])->name('calendar.reschedule');
    Route::delete('/calendar/items', [WorkspaceV3Controller::class, 'destroyCalendarItem'])->middleware('permission:content.edit|content.delete')->name('calendar.items.destroy');
    Route::post('/calendar/items/delete', [WorkspaceV3Controller::class, 'destroyCalendarItem'])->middleware('permission:content.edit|content.delete')->name('calendar.items.destroy.post');

    // =====================================================================
    // 3. DISTRIBUTION & INSIGHTS — Publishing & Performance Report
    // =====================================================================
    Route::get('/publishing', [WorkspaceV3Controller::class, 'publishing'])->middleware('permission:content.view')->name('publishing.index');
    Route::post('/publications', [WorkspaceV3Controller::class, 'storePublication'])->middleware('permission:publishing.manage')->name('publications.store');
    Route::patch('/publications/{id}/checklist', [WorkspaceV3Controller::class, 'togglePublishChecklist'])->middleware('permission:publishing.manage')->name('publications.checklist');
    Route::post('/publications/{id}/publish', [WorkspaceV3Controller::class, 'markPublished'])->middleware('permission:publishing.manage')->name('publications.publish');
    Route::post('/publishing/instagram/publish', [InstagramOperationsController::class, 'publishOrSchedule'])->middleware('permission:publishing.manage')->name('publishing.instagram.publish');
    Route::delete('/publishing/instagram/schedules/{schedule}', [InstagramOperationsController::class, 'cancelSchedule'])->middleware('permission:publishing.manage')->name('publishing.instagram.cancelSchedule');
    Route::post('/publishing/youtube/publish', [YouTubeOperationsController::class, 'publishOrSchedule'])->middleware('permission:publishing.manage')->name('publishing.youtube.publish');
    Route::delete('/publishing/youtube/schedules/{schedule}', [YouTubeOperationsController::class, 'cancelSchedule'])->middleware('permission:publishing.manage')->name('publishing.youtube.cancelSchedule');

    Route::get('/instagram/comments', [InstagramOperationsController::class, 'commentsIndex'])->middleware('permission:content.view')->name('instagram.comments.index');
    Route::get('/instagram/library', [InstagramOperationsController::class, 'libraryIndex'])->middleware('permission:content.view')->name('instagram.library.index');
    Route::get('/youtube/library', [YouTubeOperationsController::class, 'libraryIndex'])->middleware('permission:content.view')->name('youtube.library.index');
    Route::post('/instagram/comments/sync', [InstagramOperationsController::class, 'syncComments'])->middleware('permission:comments.moderate|publishing.manage')->name('instagram.comments.sync');
    Route::post('/instagram/comments/{comment}/reply', [InstagramOperationsController::class, 'replyComment'])->middleware('permission:comments.moderate|publishing.manage')->name('instagram.comments.reply');
    Route::patch('/instagram/comments/{comment}/hide', [InstagramOperationsController::class, 'toggleHideComment'])->middleware('permission:comments.moderate|publishing.manage')->name('instagram.comments.hide');
    Route::delete('/instagram/comments/{comment}', [InstagramOperationsController::class, 'destroyComment'])->middleware('permission:comments.moderate|publishing.manage')->name('instagram.comments.destroy');
    Route::post('/instagram/comments/{comment}/convert', [InstagramOperationsController::class, 'convertToContent'])->middleware('permission:content.edit')->name('instagram.comments.convert');

    Route::get('/report', [WorkspaceV3Controller::class, 'report'])->middleware('permission:reports.view')->name('report.index');
    Route::get('/report/export-excel', [WorkspaceV3Controller::class, 'exportReportExcel'])->middleware('permission:reports.view')->name('report.export.excel');
    Route::get('/report/template-excel', [WorkspaceV3Controller::class, 'downloadReportTemplateExcel'])->middleware('permission:reports.view')->name('report.template.excel');
    Route::post('/report/metrics', [WorkspaceV3Controller::class, 'storeReportMetric'])->middleware('permission:publishing.manage')->name('report.metrics.store');
    Route::post('/report/metrics/import-excel', [WorkspaceV3Controller::class, 'importReportCsv'])->middleware('permission:publishing.manage')->name('report.metrics.excel');
    Route::post('/report/metrics/import-csv', [WorkspaceV3Controller::class, 'importReportCsv'])->middleware('permission:publishing.manage')->name('report.metrics.csv');

    Route::get('/analytics', function (Request $request) {
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');
        $platformFilter = trim((string) $request->query('platform', 'all')) ?: 'all';
        $formatFilter = trim((string) $request->query('format', 'all')) ?: 'all';
        $cleanDateFrom = is_string($dateFrom) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom) === 1 ? $dateFrom : null;
        $cleanDateTo = is_string($dateTo) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo) === 1 ? $dateTo : null;

        $state = WorkspaceV3Controller::hydrateWorkspace($request, [
            'includeRelations' => false,
            'publishedLimit' => 500,
            'dateFrom' => $cleanDateFrom,
            'dateTo' => $cleanDateTo,
            'platformFilter' => $platformFilter,
            'formatFilter' => $formatFilter,
        ]);

        return Inertia::render('Analytics/Index', [
            'today' => now()->toDateString(),
            'contentItems' => $state['contentItems'],
            'publications' => $state['publications'],
            'team' => WorkspaceV3Controller::buildRealTeamWorkloadFromDb($state['team']),
            'sessionMetrics' => $request->session()->get('sparc.analytics_posts', []),
            'instagramSettings' => $state['settings']['instagram'] ?? [],
            'archiveSyncState' => WorkspaceV3Controller::buildInstagramArchiveSyncState(),
            'youtubeSettings' => WorkspaceV3Controller::resolveYouTubeSettingsPayload($request),
            'youtubeArchiveSyncState' => WorkspaceV3Controller::buildYouTubeArchiveSyncState(),
            'reportSummary' => WorkspaceV3Controller::buildReportSummaryFromDb(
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
    })->middleware('permission:reports.view')->name('analytics.index');
    Route::post('/analytics/metrics', [WorkspaceActionController::class, 'storeAnalyticsMetric'])->middleware('permission:publishing.manage')->name('analytics.metrics.store');

    // =====================================================================
    // 4. CREATIVE RESOURCES — Studio, Resource Library & Visual Assets
    // =====================================================================
    Route::get('/studio', function (Request $request) {
        WorkspaceV3Controller::resolveAuthContextData($request);

        return Inertia::render('Studio/Index', [
            'sessionProjects' => $request->session()->get('sparc.studio_projects', []),
        ]);
    })->middleware('permission:content.view')->name('studio.index');

    Route::post('/studio/projects', [WorkspaceActionController::class, 'storeStudioProject'])->middleware('permission:content.create|content.edit')->name('studio.store');

    Route::get('/studio/{id}', function (Request $request, string $id) {
        WorkspaceV3Controller::resolveAuthContextData($request);
        /** @var array<int, array<string, mixed>> $sessionProjects */
        $sessionProjects = $request->session()->get('sparc.studio_projects', []);
        $matched = collect($sessionProjects)->firstWhere('id', $id);

        return Inertia::render('Studio/Show', [
            'projectId' => $id,
            'sessionProject' => $matched,
            'trendHooks' => app(TrendFinderService::class)->hookIdeas(),
        ]);
    })->middleware('permission:content.view')->name('studio.show');

    Route::get('/assets', [WorkspaceV3Controller::class, 'assets'])->middleware('permission:content.view')->name('assets.index');
    Route::post('/assets', [WorkspaceV3Controller::class, 'storeAsset'])->middleware('permission:assets.manage')->name('assets.store');
    Route::delete('/assets/{id}', [WorkspaceV3Controller::class, 'destroyAsset'])->middleware('permission:assets.manage')->name('assets.destroy');

    // =====================================================================
    // 5. COLLABORATION & RBAC — Team, Roles & Integration
    // =====================================================================
    Route::get('/roles', [RoleController::class, 'index'])->middleware('permission:roles.view')->name('roles.index');
    Route::middleware('permission:roles.manage')->group(function () {
        Route::post('/roles', [RoleController::class, 'store'])->name('roles.store');
        Route::patch('/roles/{role}', [RoleController::class, 'update'])->name('roles.update');
        Route::put('/roles/{role}/permissions', [RoleController::class, 'syncPermissions'])->name('roles.permissions.sync');
        Route::delete('/roles/{role}', [RoleController::class, 'destroy'])->name('roles.destroy');
    });

    Route::get('/team', [TeamController::class, 'index'])->middleware('permission:teams.view')->name('team.index');
    Route::post('/team/invite', [TeamMemberController::class, 'store'])->middleware('permission:teams.manage')->name('team.invite');
    Route::patch('/team/{user}', [TeamMemberController::class, 'update'])->whereNumber('user')->middleware('permission:teams.manage')->name('team.member.update');
    Route::patch('/team/{id}/role', [TeamMemberController::class, 'updateRole'])->middleware('permission:users.assign_role')->name('team.role');
    Route::delete('/team/{id}', [TeamMemberController::class, 'destroy'])->middleware('permission:teams.manage')->name('team.destroy');

    Route::middleware('permission:teams.manage')->group(function () {
        Route::patch('/teams/{team}', [TeamController::class, 'update'])->name('teams.update');
        Route::delete('/teams/{team}', [TeamController::class, 'destroy'])->name('teams.destroy');
        Route::post('/teams/{team}/members', [TeamController::class, 'attachMember'])->name('teams.members.store');
        Route::patch('/teams/{team}/members/{user}', [TeamController::class, 'updateMember'])->name('teams.members.update');
        Route::delete('/teams/{team}/members/{user}', [TeamController::class, 'detachMember'])->name('teams.members.destroy');
    });

    Route::get('/integrations', [IntegrationController::class, 'index'])->middleware('permission:integrations.view')->name('integrations.index');
    Route::middleware('permission:integrations.manage')->group(function () {
        Route::post('/integrations', [IntegrationController::class, 'store'])->name('integrations.store');
        Route::patch('/integrations/{integration}', [IntegrationController::class, 'update'])->name('integrations.update');
        Route::patch('/integrations/{integration}/toggle', [IntegrationController::class, 'toggle'])->name('integrations.toggle');
        Route::post('/integrations/{integration}/test', [IntegrationController::class, 'test'])->name('integrations.test');
        Route::delete('/integrations/{integration}', [IntegrationController::class, 'destroy'])->name('integrations.destroy');
    });

    // =====================================================================
    // 6. ADMINISTRATION, ROLE SWITCHING & REAL POLLING NOTIFICATIONS
    // =====================================================================
    Route::get('/settings', [WorkspaceV3Controller::class, 'settings'])->middleware('permission:settings.manage')->name('settings.index');
    Route::patch('/settings', [WorkspaceV3Controller::class, 'updateSettings'])->middleware('permission:settings.manage')->name('settings.update');
    Route::put('/settings/brand-profile', [AiSettingsController::class, 'updateBrandProfile'])->middleware('permission:settings.manage|ai.configure')->name('settings.brandProfile.update');
    Route::post('/settings/pilars', [ContentPillarController::class, 'store'])->middleware('permission:pillars.manage')->name('settings.pilars.store');
    Route::patch('/settings/pilars/{contentPillar}', [ContentPillarController::class, 'update'])->middleware('permission:pillars.manage')->name('settings.pilars.update');
    Route::delete('/settings/pilars/{contentPillar}', [ContentPillarController::class, 'destroy'])->middleware('permission:pillars.manage')->name('settings.pilars.destroy');
    Route::post('/settings/haloapu/sync', [WorkspaceV3Controller::class, 'syncHaloApu'])->middleware('permission:settings.manage|integrations.manage')->name('settings.haloapu.sync');
    Route::post('/settings/haloapu/sync-accounts', [WorkspaceV3Controller::class, 'syncHaloApuAccounts'])->middleware('permission:settings.manage|teams.manage')->name('settings.haloapu.syncAccounts');
    Route::post('/settings/haloapu/test', [WorkspaceV3Controller::class, 'testHaloApuConnection'])->middleware('permission:settings.manage|integrations.manage')->name('settings.haloapu.test');
    Route::patch('/settings/haloapu', [WorkspaceV3Controller::class, 'updateHaloApuSettings'])->middleware('permission:settings.manage|integrations.manage')->name('settings.haloapu.update');
    Route::patch('/settings/instagram', [WorkspaceV3Controller::class, 'updateInstagramSettings'])->middleware('permission:settings.manage|integrations.manage')->name('settings.instagram.update');
    Route::post('/settings/instagram/test', [WorkspaceV3Controller::class, 'testInstagramConnection'])->middleware('permission:settings.manage|integrations.manage')->name('settings.instagram.test');
    Route::get('/settings/instagram/oauth/redirect', [WorkspaceV3Controller::class, 'redirectToInstagramOAuth'])->middleware('permission:settings.manage|integrations.manage')->name('settings.instagram.oauth.redirect');
    Route::get('/settings/instagram/oauth/callback', [WorkspaceV3Controller::class, 'handleInstagramOAuthCallback'])->middleware('permission:settings.manage|integrations.manage')->name('settings.instagram.oauth.callback');
    Route::post('/settings/instagram/select-account', [WorkspaceV3Controller::class, 'selectInstagramAccount'])->middleware('permission:settings.manage|integrations.manage')->name('settings.instagram.selectAccount');
    Route::post('/settings/instagram/refresh-token', [InstagramOperationsController::class, 'refreshToken'])->middleware('permission:settings.manage|integrations.manage')->name('settings.instagram.refreshToken');
    Route::post('/settings/instagram/sync-profile', [InstagramOperationsController::class, 'syncProfileAndInsights'])->middleware('permission:settings.manage|publishing.manage|content.edit')->name('settings.instagram.syncProfile');
    Route::post('/settings/instagram/sync-ads', [InstagramOperationsController::class, 'syncAds'])->middleware('permission:settings.manage|publishing.manage|content.edit')->name('settings.instagram.syncAds');
    Route::post('/settings/instagram/sync-demographics', [InstagramOperationsController::class, 'syncDemographics'])->middleware('permission:settings.manage|publishing.manage|content.edit')->name('settings.instagram.syncDemographics');
    Route::post('/settings/instagram/sync-stories', [InstagramOperationsController::class, 'syncStories'])->middleware('permission:settings.manage|publishing.manage|content.edit')->name('settings.instagram.syncStories');
    Route::post('/settings/instagram/sync-mentions', [InstagramOperationsController::class, 'syncMentions'])->middleware('permission:settings.manage|publishing.manage|content.edit')->name('settings.instagram.syncMentions');
    Route::delete('/settings/instagram/disconnect', [WorkspaceV3Controller::class, 'disconnectInstagram'])->middleware('permission:settings.manage|integrations.manage')->name('settings.instagram.disconnect');
    Route::patch('/settings/youtube', [YouTubeOperationsController::class, 'updateSettings'])->middleware('permission:settings.manage|integrations.manage')->name('settings.youtube.update');
    Route::post('/settings/youtube/test', [YouTubeOperationsController::class, 'testConnection'])->middleware('permission:settings.manage|integrations.manage')->name('settings.youtube.test');
    Route::get('/settings/youtube/oauth/redirect', [YouTubeOperationsController::class, 'redirectToOAuth'])->middleware('permission:settings.manage|integrations.manage')->name('settings.youtube.oauth.redirect');
    Route::get('/settings/youtube/oauth/callback', [YouTubeOperationsController::class, 'handleOAuthCallback'])->middleware('permission:settings.manage|integrations.manage')->name('settings.youtube.oauth.callback');
    Route::post('/settings/youtube/select-channel', [YouTubeOperationsController::class, 'selectChannel'])->middleware('permission:settings.manage|integrations.manage')->name('settings.youtube.selectChannel');
    Route::post('/settings/youtube/refresh-token', [YouTubeOperationsController::class, 'refreshToken'])->middleware('permission:settings.manage|integrations.manage')->name('settings.youtube.refreshToken');
    Route::post('/settings/youtube/sync-profile', [YouTubeOperationsController::class, 'syncProfile'])->middleware('permission:settings.manage|integrations.manage|publishing.manage|content.edit')->name('settings.youtube.syncProfile');
    Route::post('/settings/youtube/sync-demographics', [YouTubeOperationsController::class, 'syncDemographics'])->middleware('permission:settings.manage|integrations.manage|publishing.manage|content.edit')->name('settings.youtube.syncDemographics');
    Route::delete('/settings/youtube/disconnect', [YouTubeOperationsController::class, 'disconnect'])->middleware('permission:settings.manage|integrations.manage')->name('settings.youtube.disconnect');

    Route::get('/trash', function (Request $request) {
        WorkspaceV3Controller::resolveAuthContextData($request);

        return Inertia::render('Trash/Index', [
            'sessionTrash' => $request->session()->get('sparc.trash_items', []),
        ]);
    })->middleware('permission:content.view')->name('trash.index');

    Route::get('/poll/updates', [WorkspaceV3Controller::class, 'pollUpdates'])->name('poll.updates');
    Route::post('/notifications/{id}/read', [WorkspaceV3Controller::class, 'markNotificationRead'])->name('notifications.read');
    Route::post('/notifications/read-all', [WorkspaceV3Controller::class, 'markAllNotificationsRead'])->name('notifications.readAll');

    // =====================================================================
    // 7. HERMES — agent konten, hook bank, dan pencarian tren
    // =====================================================================
    Route::prefix('trace-apu')->name('traceapu.')->group(function () {
        Route::get('/panel', [TraceApuController::class, 'panel'])->middleware('permission:content.view|ai.use')->name('panel');
        Route::post('/chat', [TraceApuController::class, 'chat'])->middleware(['permission:ai.use', 'throttle:20,1'])->name('chat');
        Route::put('/instructions', [TraceApuController::class, 'updateInstructions'])->middleware('permission:ai.use')->name('instructions');
        Route::delete('/history', [TraceApuController::class, 'forget'])->middleware('permission:ai.use')->name('forget');
        Route::post('/draft', [TraceApuController::class, 'draft'])->middleware(['permission:ai.use', 'throttle:10,1'])->name('draft');
        Route::post('/caption', [TraceApuController::class, 'applyCaption'])->middleware('permission:content.edit')->name('caption.apply');
        Route::get('/trends', [TraceApuController::class, 'trends'])->middleware('permission:content.view|ai.use')->name('trends');
        Route::put('/provider', [AiSettingsController::class, 'update'])->middleware('permission:ai.configure|integrations.manage')->name('provider.update');
        Route::get('/provider/models', [AiSettingsController::class, 'models'])->middleware('permission:ai.configure|integrations.manage')->name('provider.models');
    });

    // =====================================================================
    // 8. USER PROFILE & ACCOUNT MANAGEMENT
    // =====================================================================
    Route::get('/profile', [ProfileController::class, 'edit'])->name('profile.edit');
    Route::patch('/profile', [ProfileController::class, 'update'])->name('profile.update');
    Route::post('/profile/avatar', [ProfileController::class, 'updateAvatar'])->name('profile.avatar');
    Route::put('/profile/password', [ProfileController::class, 'updatePassword'])->name('profile.password');

    // =====================================================================
    // 9. AI TRENDS — Trend Finder (Gemini grounded search via Prism)
    // =====================================================================
    Route::get('/trends', [TrendsController::class, 'index'])->middleware('permission:content.view|ai.use')->name('trends.index');
    Route::post('/trends/refresh', [TrendsController::class, 'refresh'])
        ->middleware(['permission:ai.use', 'throttle:10,1'])->name('trends.refresh');
    Route::get('/trends/data', [TrendsController::class, 'data'])->middleware('permission:content.view|ai.use')->name('trends.data');
    Route::delete('/trends/{trendInsight}', [TrendsController::class, 'dismiss'])
        ->middleware('permission:ai.use|content.edit')->name('trends.dismiss');

    // =====================================================================
    // 10. AI CONTENT ANALYZER — draft review, performance read, period digest
    // =====================================================================
    Route::post('/ai/analyze-draft', [AiAnalysisController::class, 'analyzeDraft'])
        ->middleware(['permission:ai.use', 'throttle:20,1'])->name('ai.analyzeDraft');
    Route::post('/ai/analyze-post/{id}', [AiAnalysisController::class, 'analyzePost'])
        ->middleware(['permission:ai.use', 'throttle:20,1'])->name('ai.analyzePost');
    Route::get('/ai/analysis/{id}', [AiAnalysisController::class, 'show'])->middleware('permission:content.view|ai.use')->name('ai.analysis');
    Route::get('/ai/digest', [AiAnalysisController::class, 'digest'])
        ->middleware(['permission:content.view|ai.use', 'throttle:10,1'])->name('ai.digest');
});
