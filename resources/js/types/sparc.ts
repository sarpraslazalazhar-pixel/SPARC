import type {
    CanonicalWorkflowStatus,
    ContentPillarKey,
    PriorityLevel,
    SocialPlatform,
    UserRoleKey,
} from '@/Components/UI/Semantics';
import type { AccountThemeProfile } from '@/types/traceApu';

export interface ProductionTaskItem {
    id: string;
    title: string;
    taskType: 'scripting' | 'design' | 'video' | 'review' | 'approval' | 'distribution' | 'other';
    status: 'todo' | 'in_progress' | 'done' | 'blocked';
    assignedTo: string;
    dueDate: string;
}

export interface ContentCommentItem {
    id: string;
    author: string;
    roleLabel: string;
    comment: string;
    isRevisionNote: boolean;
    createdAt: string;
}

export interface WorkflowHistoryEntry {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    actor: string;
    timestamp: string;
    note: string;
}

export interface InstagramPublicComment {
    id: string;
    igCommentId: string;
    igMediaId?: string;
    mediaPermalink?: string | null;
    mediaCaptionExcerpt?: string | null;
    mediaThumbnailUrl?: string | null;
    contentItemId?: string | null;
    contentCode?: string | null;
    contentTitle?: string | null;
    username: string;
    text: string;
    likeCount: number;
    isHidden: boolean;
    isReplied: boolean;
    repliedBy?: string | null;
    replyText?: string | null;
    repliedAt?: string | null;
    convertedContentItemId?: string | null;
    convertedContentCode?: string | null;
    commentedAt: string;
}

export interface InstagramScheduleItem {
    id: string;
    publicationSlotId?: string | null;
    contentItemId?: string | null;
    contentCode?: string | null;
    contentTitle?: string | null;
    mediaType: 'IMAGE' | 'REELS' | 'CAROUSEL';
    publishMode: 'immediate' | 'scheduled';
    status: 'queued' | 'uploading' | 'processing' | 'published' | 'failed' | 'cancelled';
    scheduledAt?: string | null;
    publishedAt?: string | null;
    permalink?: string | null;
    errorMessage?: string | null;
}

export interface InstagramAccountInsights {
    reach_28d?: number | null;
    views_28d?: number | null;
    accounts_engaged_28d?: number | null;
    total_interactions_28d?: number | null;
    profile_views_28d?: number | null;
    reach_non_followers?: number | null;
    reach_followers?: number | null;
    views_non_followers?: number | null;
    views_followers?: number | null;
    best_posting_hours?: string[];
    best_hours_source?: 'instagram_audience' | 'benchmark_humas';
    hourly_active_wib?: Record<string, number>;
    synced_at?: string;
}

export interface InstagramSyncLog {
    id: string;
    timestamp: string;
    operation: string;
    status: 'success' | 'error';
    latencyMs: number;
    note: string;
}

export interface MetaAdsSummary {
    total_spend: number;
    total_impressions: number;
    total_reach: number;
    total_clicks: number;
    total_inline_link_clicks?: number;
    avg_ctr: number;
    avg_cpc: number;
    avg_cpm: number;
    has_ig_breakdown?: boolean;
    ig_spend?: number;
    ig_impressions?: number;
    ig_reach?: number;
    ig_clicks?: number;
    ig_inline_link_clicks?: number;
    ig_ctr?: number;
    ig_cpc?: number;
    ig_cpm?: number;
    ig_engagements?: number;
    ig_likes?: number;
    ig_comments?: number;
    ig_saves?: number;
    ig_shares?: number;
    ig_profile_visits?: number;
    ig_messaging_started?: number;
    boosted_posts_count?: number;
    date_preset?: string;
    date_from?: string | null;
    date_to?: string | null;
}

export interface MetaAdMetrics {
    spend: number;
    impressions: number;
    reach: number;
    clicks: number;
    inline_link_clicks?: number;
    ctr: number;
    cpc: number;
    cpm: number;
    post_engagement?: number;
    likes?: number;
    comments?: number;
    saves?: number;
    shares?: number;
    video_views?: number;
    profile_visits?: number;
    messaging_started?: number;
}

export interface MetaAdCampaign {
    id: string;
    name: string;
    status: string;
    effective_status?: string;
    objective?: string;
    buying_type?: string;
    start_time?: string;
    stop_time?: string;
    daily_budget?: string;
    lifetime_budget?: string;
    budget_remaining?: string;
    daily_budget_amount?: number | null;
    lifetime_budget_amount?: number | null;
    budget_remaining_amount?: number | null;
    budget_source?: 'campaign' | 'adset' | null;
    targets_instagram?: boolean;
    target_platforms?: string[];
    ads_count?: number;
    metrics?: MetaAdMetrics;
    ig_metrics?: MetaAdMetrics | null;
    platform_metrics?: Record<string, MetaAdMetrics>;
}

export interface MetaInstagramAdItem {
    id: string;
    name: string;
    status: string;
    effective_status?: string;
    campaign_id: string;
    campaign_name?: string;
    adset_id?: string;
    instagram_user_id?: string | null;
    source_instagram_media_id?: string | null;
    effective_instagram_media_id?: string | null;
    instagram_permalink_url?: string | null;
    thumbnail_url?: string | null;
    caption?: string | null;
    cta_type?: string | null;
    is_boosted_post?: boolean;
    content_item_id?: string | null;
    content_code?: string | null;
    content_title?: string | null;
    metrics: MetaAdMetrics;
}

export interface InstagramBoostMediaItem {
    media_id: string;
    caption?: string;
    media_type: string;
    thumbnail_url?: string | null;
    permalink?: string;
    timestamp?: string | null;
    boost_ads_list: Array<Record<string, unknown>>;
    content_item_id?: string | null;
    content_code?: string | null;
}

export interface MetaPlatformBreakdownItem extends MetaAdMetrics {
    platform: string;
}

export interface MetaAdsData {
    accounts?: Array<{
        id: string;
        name: string;
        account_id: string;
        account_status?: number;
        currency?: string;
        currency_offset?: number;
        amount_spent?: string;
        amount_spent_amount?: number | null;
        balance_amount?: number | null;
        is_ig_linked?: boolean;
        connected_ig_accounts?: Array<{ id: string; username?: string | null }>;
    }>;
    active_account?: {
        id: string;
        name: string;
        account_id: string;
        currency?: string;
        currency_offset?: number;
        is_ig_linked?: boolean;
        connected_ig_accounts?: Array<{ id: string; username?: string | null }>;
    } | null;
    campaigns?: MetaAdCampaign[];
    ig_ads?: MetaInstagramAdItem[];
    ig_boost_media?: InstagramBoostMediaItem[];
    platform_breakdown?: MetaPlatformBreakdownItem[];
    summary: MetaAdsSummary;
    insights?: Array<{
        campaign_name?: string;
        campaign_id?: string;
        spend?: string;
        impressions?: string;
        reach?: string;
        clicks?: string;
        cpc?: string;
        cpm?: string;
        ctr?: string;
    }>;
    synced_at?: string;
}

export interface AudienceDemographicsData {
    gender_age: Record<string, number>;
    gender_distribution: {
        male: number;
        female: number;
        unspecified: number;
    };
    top_countries: Record<string, number>;
    top_cities: Record<string, number>;
    top_locales: Record<string, number>;
    has_data: boolean;
    synced_at?: string;
}

export interface InstagramStoryItem {
    id: string;
    caption?: string;
    media_type: string;
    media_url: string;
    thumbnail_url?: string;
    permalink?: string;
    timestamp?: string;
    metrics: {
        reach: number;
        views?: number;
        impressions: number;
        replies: number;
        navigation?: number;
        shares?: number;
        profile_visits?: number;
        exits?: number;
        taps_forward?: number;
        taps_back?: number;
    };
}

export interface InstagramMentionsData {
    tagged_posts: Array<{
        id: string;
        caption?: string;
        media_type?: string;
        media_url?: string;
        permalink?: string;
        timestamp?: string;
        username?: string;
        like_count?: number;
        comments_count?: number;
    }>;
    mentioned_posts: Array<{
        id: string;
        caption?: string;
        media_type?: string;
        media_url?: string;
        permalink?: string;
        timestamp?: string;
    }>;
    total_tagged: number;
    total_mentioned: number;
    synced_at?: string;
}

export interface SparcContentItem {
    id: string;
    contentId: string;
    ticketId?: string | null;
    haloapuTicketId?: string | null;
    haloapuStatus?: string | null;
    isResultAccepted?: boolean | null;
    revisionCount?: number;
    deliverableUrl?: string | null;
    haloApuDbId?: string | null;
    requesterName?: string | null;
    requesterUnit?: string | null;
    requesterAvatar?: string | null;
    assignedOperatorName?: string | null;
    title: string;
    status: CanonicalWorkflowStatus;
    priority: PriorityLevel;
    platform: SocialPlatform;
    format: string;
    pillar: ContentPillarKey;
    picName: string;
    picRole?: UserRoleKey;
    picAvatar: string;
    productionDeadline: string;
    publishDate: string;
    publishTime?: string;
    activityTitle?: string | null;
    campaignTitle?: string | null;
    brief?: string;
    caption?: string;
    publishedUrl?: string;
    igMediaId?: string | null;
    igMediaUrl?: string | null;
    igThumbnailUrl?: string | null;
    externalId?: string | null;
    externalMediaUrl?: string | null;
    externalThumbnailUrl?: string | null;
    durationSeconds?: number | null;
    watchTimeSeconds?: number | null;
    avgViewDurationSeconds?: number | null;
    subscribersGained?: number | null;
    impressions?: number | null;
    clicks?: number | null;
    refDesignUrl?: string | null;
    resultDesignUrl?: string | null;
    revisionNote?: string | null;
    performanceNotes?: string | null;
    reach?: number | null;
    views?: number;
    likes?: number;
    commentsCount?: number;
    shares?: number;
    saves?: number | null;
    reelsWatchTime?: number | null;
    reelsAvgWatchTime?: number | null;
    isAdBoosted?: boolean;
    adSpend?: number | null;
    metricsSyncedAt?: string | null;
    gridPosition?: number | null;
    kanbanOrder?: number | null;
    isCarryOver?: boolean;
    hasFullDetail?: boolean;
    igComments?: InstagramPublicComment[];
    tasks: ProductionTaskItem[];
    comments: ContentCommentItem[];
    history: WorkflowHistoryEntry[];
}

export interface InstitutionalActivity {
    id: string;
    title: string;
    activityDate: string;
    type: 'agenda' | 'event' | 'hari_besar' | 'kampanye' | 'momentum';
    description?: string;
    linkedCount?: number;
}

export interface PublicationChecklistItem {
    key: string;
    label: string;
    checked: boolean;
}

export interface PublicationMetrics {
    reach: number | null;
    impressions: number | null;
    views: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    saves: number | null;
    clicks: number | null;
    source: 'manual' | 'excel' | 'csv' | 'api';
    recordedAt: string;
}

export interface SparcPublication {
    id: string;
    contentItemId: string;
    contentId: string;
    title: string;
    platform: SocialPlatform;
    format?: string;
    caption?: string;
    mediaPreviewUrl?: string | null;
    scheduledAt: string;
    publishedActualAt: string | null;
    publishedUrl: string | null;
    picName: string;
    checklist: PublicationChecklistItem[];
    metrics: PublicationMetrics | null;
}

export interface SparcVisualAsset {
    id: string;
    title: string;
    category: 'foto' | 'video' | 'ilustrasi' | 'template_desain' | 'infografis' | 'dokumen' | 'offline' | 'online';
    session?: string | null;
    tags: string[];
    externalUrl: string;
    thumbnailUrl: string;
    contentId: string | null;
    uploadedBy: string;
    createdAt: string;
    dimensions?: string;
}

export interface RoleRef {
    id: string | number;
    slug: string;
    name: string;
    isSystem?: boolean;
    isSuperAdmin?: boolean;
    level?: number;
}

export interface RoleSummary {
    id: number;
    slug: string;
    name: string;
    description: string | null;
    isSystem: boolean;
    isSuperAdmin: boolean;
    level: number;
    usersCount: number;
    permissions: string[];
    can: {
        update: boolean;
        delete: boolean;
        syncPermissions: boolean;
    };
}

export interface PermissionItem {
    id: number;
    key: string;
    name: string;
    description: string | null;
}

export interface PermissionGroup {
    group: string;
    label: string;
    permissions: PermissionItem[];
}

export interface RoleUserSummary {
    id: string;
    name: string;
    email: string;
    avatar: string;
    isActive: boolean;
    primaryRole: string;
    roles: RoleRef[];
    canAssignRole: boolean;
}

export interface AssignableRoleOption {
    id: number;
    slug: string;
    name: string;
    isSystem: boolean;
    isSuperAdmin: boolean;
    level: number;
    assignable?: boolean;
}

export interface TeamMemberAffiliation {
    id: string;
    name: string;
    teamRole: string;
}

export interface TeamMemberRef {
    id: string;
    name: string;
    email: string;
    avatar: string;
    role: string;
    roleLabel: string;
    teamRole: string;
}

export interface TeamSummary {
    id: string;
    name: string;
    slug: string;
    code: string | null;
    description: string | null;
    isActive: boolean;
    leadUserId: string | null;
    leadName: string | null;
    membersCount: number;
    members: TeamMemberRef[];
    can: {
        update: boolean;
        delete: boolean;
        manageMembers: boolean;
    };
}

export interface TeamMemberOption {
    id: string;
    name: string;
    username?: string;
    email: string;
    roleLabel?: string;
    primaryRole: UserRoleKey;
}

export interface TeamDirectoryStats {
    totalMembers: number;
    activeMembers: number;
    totalTeams: number;
    activeTeams: number;
    overloadedMembers: number;
    overdueTasks: number;
}

export interface SparcTeamMember {
    id: string;
    name: string;
    username?: string;
    email: string;
    noWa?: string | null;
    roles: UserRoleKey[];
    roleDetails?: RoleRef[];
    primaryRole: UserRoleKey;
    roleLabel?: string;
    isActive?: boolean;
    teamIds?: string[];
    teams?: TeamMemberAffiliation[];
    avatar: string;
    activeTasks: number;
    dueThisWeek: number;
    overdueTasks: number;
    effortHours: number;
    capacityHours: number;
    status: string;
    can?: {
        update: boolean;
        assignRole: boolean;
        delete: boolean;
    };
}

export interface IntegrationSafePayload {
    id: number;
    name: string;
    slug: string;
    provider: string;
    description: string | null;
    endpointUrl: string | null;
    authType: 'none' | 'bearer' | 'api_key' | 'hmac' | 'basic' | 'oauth2' | string;
    hasApiKey: boolean;
    hasWebhookSecret: boolean;
    hasHeaders: boolean;
    headerKeys: string[];
    config: Record<string, unknown>;
    isActive: boolean;
    lastStatus: 'untested' | 'connected' | 'failed' | string;
    lastTestedAt: string | null;
    lastError: string | null;
    updatedAt: string | null;
    can: {
        update: boolean;
        delete: boolean;
        toggle: boolean;
        test: boolean;
    };
}

export interface IntegrationProviderOption {
    value: string;
    label: string;
    description: string;
    defaultAuthType: string;
}

export interface SystemIntegrationsSummary {
    ai: {
        provider: string;
        model: string;
        isConfigured: boolean;
        hasApiKey: boolean;
        baseUrl: string;
    };
    haloApu: {
        isEnabled: boolean;
        baseUrl: string;
        hasApiToken: boolean;
        hasWebhookSecret: boolean;
        lastSyncStatus: string;
        lastSyncedAt: string | null;
    };
    instagram: {
        isConnected: boolean;
        username: string;
        accountName: string;
        tokenStatus: string;
        hasAccessToken: boolean;
        lastSyncedAt: string | null;
    };
    youtube?: {
        isConnected: boolean;
        channelTitle: string;
        customUrl: string;
        subscriberCount?: number | null;
        tokenStatus: string;
        hasRefreshToken: boolean;
        lastSyncedAt: string | null;
    };
}

export interface YouTubeChannelInsights {
    views_28d?: number | null;
    estimated_minutes_watched_28d?: number | null;
    watch_time_hours_28d?: number | null;
    avg_view_duration_seconds?: number | null;
    avg_view_percentage?: number | null;
    subscribers_gained_28d?: number | null;
    subscribers_lost_28d?: number | null;
    net_subscribers_28d?: number | null;
    likes_28d?: number | null;
    comments_28d?: number | null;
    shares_28d?: number | null;
    daily?: Array<{
        date: string;
        views: number;
        estimated_minutes_watched: number;
        likes: number;
        comments: number;
        shares: number;
        subscribers_gained: number;
    }>;
    period_days?: number;
    granularity?: 'day' | 'month';
    last_final_date?: string | null;
    date_preset?: string;
    date_from?: string | null;
    date_to?: string | null;
    period_label?: string;
    short_label?: string;
    synced_at?: string;
}

export interface YouTubeDemographicsData {
    age_gender: Record<string, number>;
    gender_distribution: {
        male: number;
        female: number;
        user_specified?: number;
    };
    top_countries: Record<string, number>;
    has_data: boolean;
    date_preset?: string;
    date_from?: string | null;
    date_to?: string | null;
    period_label?: string;
    short_label?: string;
    synced_at?: string;
}

export interface YouTubeTrafficSource {
    source: string;
    label: string;
    views: number;
    watch_time_hours: number;
}

export interface YouTubeExtendedBreakdownItem {
    device?: string;
    location?: string;
    status?: string;
    label: string;
    views: number;
    watch_time_hours: number;
}

export interface YouTubeExtendedAnalyticsData {
    device_types: YouTubeExtendedBreakdownItem[];
    playback_locations: YouTubeExtendedBreakdownItem[];
    subscribed_status: YouTubeExtendedBreakdownItem[];
    has_data: boolean;
    date_preset?: string;
    date_from?: string | null;
    date_to?: string | null;
    period_label?: string;
    short_label?: string;
    synced_at?: string;
}

export interface YouTubePlaylistItem {
    id: string;
    title: string;
    item_count: number;
    privacy_status: string;
    thumbnail_url?: string;
}

export interface YouTubeScheduleItem {
    id: string;
    publicationSlotId?: string | null;
    contentItemId?: string | null;
    contentCode?: string | null;
    contentTitle?: string | null;
    videoType: 'VIDEO' | 'SHORTS';
    title: string;
    privacyStatus: 'public' | 'unlisted' | 'private';
    publishMode: 'immediate' | 'scheduled';
    status: 'queued' | 'uploading' | 'scheduled_on_youtube' | 'published' | 'failed' | 'cancelled';
    scheduledAt?: string | null;
    publishedAt?: string | null;
    ytVideoId?: string | null;
    permalink?: string | null;
    errorMessage?: string | null;
}

export interface YouTubeConnectionSettings {
    hasClientId?: boolean;
    hasClientSecret?: boolean;
    redirectUri?: string;
    oauthReady?: boolean;
    hasAccessToken?: boolean;
    hasRefreshToken?: boolean;
    connected?: boolean;
    channelId?: string;
    channelTitle?: string;
    customUrl?: string;
    description?: string | null;
    thumbnailUrl?: string | null;
    channelPublishedAt?: string | null;
    subscriberCount?: number | null;
    viewCount?: number | null;
    videoCount?: number | null;
    tokenExpiresAt?: string | null;
    tokenRefreshedAt?: string | null;
    lastTestedAt?: string | null;
    lastSyncedAt?: string | null;
    candidateChannels?: Array<{
        channelId: string;
        title: string;
        customUrl?: string;
        thumbnailUrl?: string;
        publishedAt?: string | null;
        subscriberCount?: number | null;
        videoCount?: number | null;
    }>;
    grantedScopes?: string[];
    requestedScopes?: string[];
    capabilities?: {
        basic: boolean;
        analytics: boolean;
        upload: boolean;
    };
    channelInsights?: YouTubeChannelInsights;
    demographicsData?: YouTubeDemographicsData | null;
    trafficSourcesData?: {
        sources: YouTubeTrafficSource[];
        total_views: number;
        has_data: boolean;
        date_preset?: string;
        date_from?: string | null;
        date_to?: string | null;
        period_label?: string;
        short_label?: string;
        synced_at?: string;
    } | null;
    extendedAnalyticsData?: YouTubeExtendedAnalyticsData | null;
    playlistsData?: {
        items: YouTubePlaylistItem[];
        total: number;
        synced_at?: string;
    } | null;
    quotaUsage?: {
        date: string;
        used_units: number;
        daily_limit: number;
        usage_pct: number;
        by_operation?: Record<string, number>;
        updated_at?: string;
    } | null;
    syncLogs?: InstagramSyncLog[];
}

export interface SparcSystemSettings {
    monthlyContentTarget: number;
    workingHoursStart: string;
    workingHoursEnd: string;
    pollingIntervalSeconds: number;
    lastSyncAt: string;
    tokenHealthy: boolean;
    platforms: Array<{ key: string; label: string }>;
    haloApuLogs: Array<{
        id: string;
        timestamp: string;
        status: 'success' | 'error';
        fetched: number;
        latencyMs: number;
        note: string;
    }>;
    haloApu?: {
        isEnabled: boolean;
        baseUrl: string;
        hasApiToken?: boolean;
        hasWebhookSecret?: boolean;
        autoSolveOnPublish: boolean;
        lastSyncAt: string;
        lastStatus: string;
    };
    ai?: {
        provider: 'gemini' | 'openai';
        base_url: string;
        resolved_base_url: string;
        model: string;
        embedding_model: string;
        has_api_key: boolean;
        key_source: 'database' | 'env' | 'none' | string;
    };
    accountTheme?: AccountThemeProfile;
    instagram?: {
        appId?: string;
        hasAppSecret?: boolean;
        redirectUri?: string;
        oauthReady?: boolean;
        accountId?: string;
        accessToken?: string;
        hasAccessToken?: boolean;
        connected?: boolean;
        username?: string;
        name?: string;
        biography?: string | null;
        website?: string | null;
        profilePictureUrl?: string | null;
        followersCount?: number | null;
        followsCount?: number | null;
        mediaCount?: number | null;
        pageName?: string;
        tokenExpiresAt?: string | null;
        tokenDaysRemaining?: number | null;
        tokenRefreshedAt?: string | null;
        lastTestedAt?: string;
        lastSyncedAt?: string | null;
        commentsSyncedAt?: string | null;
        grantedScopes?: string[];
        requestedScopes?: string[];
        capabilities?: {
            basic: boolean;
            insights: boolean;
            publish: boolean;
            comments?: boolean;
            ads?: boolean;
        };
        accountInsights?: InstagramAccountInsights;
        bestPostingHours?: string[];
        rateLimitUsage?: {
            call_pct: number;
            cpu_pct: number;
            time_pct: number;
            source?: string;
            updated_at?: string;
        } | null;
        syncLogs?: InstagramSyncLog[];
        adsData?: MetaAdsData | null;
        demographicsData?: AudienceDemographicsData | null;
        storiesData?: InstagramStoryItem[];
        mentionsData?: InstagramMentionsData | null;
        candidateAccounts?: Array<{
            accountId: string;
            username: string;
            name?: string;
            pageId?: string;
            pageName?: string;
        }>;
    };
    youtube?: YouTubeConnectionSettings;
}

export interface DashboardIncomingTicket {
    id: string;
    haloapuTicketId: string;
    sourceType: 'video_reels' | 'desain_feed';
    title: string;
    brief: string;
    requesterName: string;
    requesterUnit?: string;
    requesterAvatar: string;
    targetDate: string;
    haloapuStatus: 'open' | 'on_proses' | 'pending' | 'need_revision' | 'solve' | 'reject' | 'dibatalkan';
    syncStatus: 'pending' | 'converted' | 'ignored';
    createdAt: string;
    formSnapshot: Record<string, string>;
    revisionCount?: number;
    isResultAccepted?: boolean;
    isSlaBreached?: boolean;
    slaResponseDeadline?: string;
    slaResolutionDeadline?: string;
    attachments: Array<{
        id?: string;
        fileName: string;
        url: string;
        fileSize?: string;
    }>;
    logs?: Array<{
        id: string;
        aksi: string;
        actor: string;
        catatan: string;
        timestamp: string;
    }>;
}

export interface DashboardTrendPoint {
    key: string;
    label: string;
    fullLabel: string;
    reach: number;
    interactions: number;
    byPlatform: Record<
        string,
        {
            reach: number;
            interactions: number;
        }
    >;
}
