import type { AiAnalysisResult } from '@/types/ai';

export interface TraceApuSource {
    title: string;
    url: string;
}

export interface AccountThemeProfile {
    account_name: string;
    niche: string;
    target_audience: string;
    tone_of_voice: string;
    focus_topics: string;
    avoid_topics: string;
    resolved_name: string;
    resolved_niche: string;
    resolved_audience: string;
    resolved_tone: string;
    resolved_topics: string[];
    resolved_avoid: string;
    ig_connected: boolean;
    ig_username: string;
    ig_bio: string;
    has_custom_profile: boolean;
    pillars: Array<{ key: string; label: string }>;
    top_formats: string[];
    top_content_titles: string[];
    content_sample_count: number;
}

export interface BrandProfileFormPayload {
    account_name: string;
    niche: string;
    target_audience: string;
    tone_of_voice: string;
    focus_topics: string;
    avoid_topics: string;
}

export interface TrendInsightItem {
    id: number;
    title: string;
    summary: string;
    category: 'format' | 'topic' | 'hashtag' | 'audio' | 'news' | string;
    momentum: 'rising' | 'steady' | 'declining' | string;
    relevance_score: number;
    hook_ideas: Array<{ hook: string; rationale: string }>;
    content_ideas: string[];
    recommended_pillars?: string[];
    recommended_format?: 'reels_shorts' | 'carousel_feed' | 'single_feed' | string | null;
    search_focus?: string | null;
    grounding_mode?: 'gemini_search' | 'hybrid_rss' | 'ai_curated' | string;
    sources: TraceApuSource[];
    refreshed_at: string | null;
}

export interface TrendHook {
    id: string;
    trend_id?: number;
    category: string;
    text: string;
    rationale: string;
    trend: string;
    recommended_pillars?: string[];
    recommended_format?: string | null;
}

export interface TraceApuHistoryEntry {
    role: 'user' | 'assistant' | string;
    content: string;
}

export interface TraceApuInstructions {
    persona: string;
    rules: string[];
}

export interface TraceApuPanelPayload {
    configured: boolean;
    scope: string;
    greeting: string;
    trends: Array<{ id: number; title: string; momentum: string; category: string }>;
    history: TraceApuHistoryEntry[];
    instructions: TraceApuInstructions;
}

export interface CaptionSuggestion {
    content_ref: string;
    caption: string;
    rationale: string;
}

export interface TraceApuStreamEvent {
    type: 'delta' | 'tool' | 'done' | 'error';
    content?: string;
    answer?: string;
    message?: string;
    suggestions?: CaptionSuggestion[];
}

export interface TrendFeed {
    trends: TrendInsightItem[];
    hooks: TrendHook[];
    configured: boolean;
    lastRefreshed: string | null;
    accountTheme?: AccountThemeProfile;
    saved?: number;
}

export interface TraceApuDraft {
    draft: Partial<AiAnalysisResult> & {
        hook?: string;
        body?: string;
        cta?: string;
        relevance_score?: number;
    };
}
