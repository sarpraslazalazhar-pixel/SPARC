<?php

namespace App\Services;

use App\Models\AiSetting;
use App\Models\ContentItem;
use App\Models\ContentPillar;
use App\Models\InstagramConnection;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Throwable;

/**
 * Shared dynamic account-theme context for TrendFinderService and TraceApuService.
 *
 * Combines saved brand profile settings, connected Instagram profile metadata,
 * active content pillars, and real content history so AI suggestions stay anchored
 * to the actual workspace account rather than hardcoded personas.
 */
class AccountThemeService
{
    /**
     * Build the full resolved account theme profile.
     *
     * @return array{
     *     account_name: string,
     *     niche: string,
     *     target_audience: string,
     *     tone_of_voice: string,
     *     focus_topics: string,
     *     avoid_topics: string,
     *     resolved_name: string,
     *     resolved_niche: string,
     *     resolved_audience: string,
     *     resolved_tone: string,
     *     resolved_topics: list<string>,
     *     resolved_avoid: string,
     *     ig_connected: bool,
     *     ig_username: string,
     *     ig_bio: string,
     *     has_custom_profile: bool,
     *     pillars: list<array{key: string, label: string}>,
     *     top_formats: list<string>,
     *     top_content_titles: list<string>,
     *     content_sample_count: int
     * }
     */
    public function profile(): array
    {
        $custom = $this->customBrandProfile();
        $ig = $this->instagramProfile();
        $pillars = $this->activePillars();
        $contentSignals = $this->contentSignals();

        $hasCustom = collect($custom)->contains(static fn (string $val): bool => $val !== '');

        $igDisplayName = $this->cleanMeaningfulText($ig['name'] ?: $ig['page_name']);
        $igHandle = $ig['username'] !== '' ? '@'.$ig['username'] : '';

        $resolvedName = $custom['account_name'] !== ''
            ? $custom['account_name']
            : ($igDisplayName !== '' ? ($igHandle !== '' ? "{$igDisplayName} ({$igHandle})" : $igDisplayName) : ($igHandle !== '' ? $igHandle : 'Akun Workspace SPARC'));

        $pillarLabels = array_map(static fn (array $p): string => $p['label'], $pillars);
        $pillarText = $pillarLabels !== [] ? implode(', ', $pillarLabels) : 'Edukasi, Informasi, Event, Promosi';

        $inferredNicheParts = [];
        if ($ig['biography'] !== '') {
            $inferredNicheParts[] = $ig['biography'];
        }
        $inferredNicheParts[] = 'Fokus pilar konten: '.$pillarText;
        if ($contentSignals['hashtags'] !== []) {
            $inferredNicheParts[] = 'Topik konten aktif: '.implode(', ', array_slice($contentSignals['hashtags'], 0, 8));
        }

        $resolvedNiche = $custom['niche'] !== ''
            ? $custom['niche']
            : implode('. ', $inferredNicheParts);

        $resolvedAudience = $custom['target_audience'] !== ''
            ? $custom['target_audience']
            : ($ig['audience_summary'] !== '' ? $ig['audience_summary'] : 'Audiens media sosial Indonesia yang relevan dengan pilar konten akun');

        $resolvedTone = $custom['tone_of_voice'] !== ''
            ? $custom['tone_of_voice']
            : 'Informatif, hangat, empatik, relevan, dan profesional dalam Bahasa Indonesia';

        $customTopics = $this->splitKeywords($custom['focus_topics']);
        $resolvedTopics = $customTopics !== []
            ? $customTopics
            : array_values(array_unique(array_filter([
                ...$contentSignals['hashtags'],
                ...array_slice($pillarLabels, 0, 6),
            ])));

        $resolvedAvoid = $custom['avoid_topics'] !== ''
            ? $custom['avoid_topics']
            : 'Topik sensitif SARA, politik praktis, hoaks, clickbait menyesatkan, atau konten berisiko reputasi';

        return [
            'account_name' => $custom['account_name'],
            'niche' => $custom['niche'],
            'target_audience' => $custom['target_audience'],
            'tone_of_voice' => $custom['tone_of_voice'],
            'focus_topics' => $custom['focus_topics'],
            'avoid_topics' => $custom['avoid_topics'],
            'resolved_name' => $resolvedName,
            'resolved_niche' => $resolvedNiche,
            'resolved_audience' => $resolvedAudience,
            'resolved_tone' => $resolvedTone,
            'resolved_topics' => array_slice($resolvedTopics, 0, 12),
            'resolved_avoid' => $resolvedAvoid,
            'ig_connected' => $ig['connected'],
            'ig_username' => $ig['username'],
            'ig_bio' => $ig['biography'],
            'has_custom_profile' => $hasCustom,
            'pillars' => $pillars,
            'top_formats' => $contentSignals['top_formats'],
            'top_content_titles' => $contentSignals['top_titles'],
            'content_sample_count' => $contentSignals['count'],
        ];
    }

    /**
     * Dynamic default persona for TRACE APU when no custom steering override exists.
     */
    public function defaultPersona(): string
    {
        $profile = $this->profile();

        return sprintf(
            'Analis dan perencana konten media sosial untuk %s (%s). Gunakan gaya bahasa %s, jawaban padat dan selalu actionable.',
            $profile['resolved_name'],
            Str::limit($profile['resolved_niche'], 140),
            Str::limit($profile['resolved_tone'], 100)
        );
    }

    /**
     * Prompt context block shared by TrendFinderService and TraceApuService.
     */
    public function promptBlock(): string
    {
        $profile = $this->profile();

        $pillarLines = array_map(
            static fn (array $pillar): string => "{$pillar['key']} ({$pillar['label']})",
            $profile['pillars']
        );

        $lines = [
            'Profil & Tema Akun Aktif:',
            '- Akun / Brand: '.$profile['resolved_name'],
            '- Niche & Karakter: '.$profile['resolved_niche'],
            '- Target Audiens: '.$profile['resolved_audience'],
            '- Gaya Bahasa / Tone: '.$profile['resolved_tone'],
            '- Pilar Konten Aktif: '.($pillarLines !== [] ? implode(', ', $pillarLines) : 'edukasi (Edukasi)'),
        ];

        if ($profile['resolved_topics'] !== []) {
            $lines[] = '- Kata Kunci & Topik Relevan: '.implode(', ', $profile['resolved_topics']);
        }

        if ($profile['top_formats'] !== []) {
            $lines[] = '- Format Utama yang Dipakai Akun: '.implode(', ', $profile['top_formats']);
        }

        if ($profile['top_content_titles'] !== []) {
            $lines[] = '- Contoh Konten Performa / Terbaru Akun: '.implode(' | ', $profile['top_content_titles']);
        }

        $lines[] = '- Hindari: '.$profile['resolved_avoid'];

        return implode("\n", $lines);
    }

    /**
     * Generate Indonesian search queries for public RSS trend discovery.
     *
     * @return list<string>
     */
    public function searchKeywords(?string $focusPillar = null, ?string $focusTopic = null): array
    {
        $profile = $this->profile();
        $queries = [];

        $cleanTopic = trim((string) $focusTopic);
        $pillarLabel = '';
        if ($focusPillar !== null && $focusPillar !== '' && $focusPillar !== 'all') {
            foreach ($profile['pillars'] as $pillar) {
                if ($pillar['key'] === $focusPillar) {
                    $pillarLabel = $pillar['label'];
                    break;
                }
            }
            if ($pillarLabel === '') {
                $pillarLabel = str_replace(['_', '-'], ' ', $focusPillar);
            }
        }

        if ($cleanTopic !== '') {
            $queries[] = $cleanTopic.' Indonesia';
            $queries[] = 'tren '.$cleanTopic.' media sosial';
        }

        if ($pillarLabel !== '') {
            $topicHint = implode(' ', array_slice($profile['resolved_topics'], 0, 2));
            $queries[] = trim("tren konten {$pillarLabel} {$topicHint} Indonesia");
        }

        if ($cleanTopic === '' && $pillarLabel === '') {
            $topics = array_slice($profile['resolved_topics'], 0, 3);
            if ($topics !== []) {
                $queries[] = implode(' ', $topics).' Indonesia';
            }
            $queries[] = 'tren konten Instagram Reels TikTok Indonesia';
            $queries[] = 'topik viral media sosial Indonesia hari ini';
        } elseif (count($queries) < 2) {
            $queries[] = 'tren konten Instagram Reels TikTok Indonesia';
        }

        return array_values(array_slice(array_unique(array_filter(array_map('trim', $queries))), 0, 4));
    }

    /**
     * @return array{account_name: string, niche: string, target_audience: string, tone_of_voice: string, focus_topics: string, avoid_topics: string}
     */
    private function customBrandProfile(): array
    {
        $empty = [
            'account_name' => '',
            'niche' => '',
            'target_audience' => '',
            'tone_of_voice' => '',
            'focus_topics' => '',
            'avoid_topics' => '',
        ];

        try {
            if (! Schema::hasTable('ai_settings') || ! Schema::hasColumn('ai_settings', 'brand_profile')) {
                return $empty;
            }

            $stored = (array) (AiSetting::current()->brand_profile ?? []);

            return [
                'account_name' => trim((string) ($stored['account_name'] ?? '')),
                'niche' => trim((string) ($stored['niche'] ?? '')),
                'target_audience' => trim((string) ($stored['target_audience'] ?? '')),
                'tone_of_voice' => trim((string) ($stored['tone_of_voice'] ?? '')),
                'focus_topics' => trim((string) ($stored['focus_topics'] ?? '')),
                'avoid_topics' => trim((string) ($stored['avoid_topics'] ?? '')),
            ];
        } catch (Throwable) {
            return $empty;
        }
    }

    /**
     * @return array{connected: bool, username: string, name: string, page_name: string, biography: string, audience_summary: string}
     */
    private function instagramProfile(): array
    {
        $empty = [
            'connected' => false,
            'username' => '',
            'name' => '',
            'page_name' => '',
            'biography' => '',
            'audience_summary' => '',
        ];

        try {
            if (! Schema::hasTable('instagram_connections')) {
                return $empty;
            }

            $conn = InstagramConnection::query()->first();
            if (! $conn instanceof InstagramConnection) {
                return $empty;
            }

            $audienceParts = [];
            $demo = (array) ($conn->demographics_data ?? []);
            if (! empty($demo['has_data'])) {
                $cities = array_slice(array_keys((array) ($demo['top_cities'] ?? [])), 0, 3);
                if ($cities !== []) {
                    $audienceParts[] = 'Kota dominan: '.implode(', ', $cities);
                }
                $gender = (array) ($demo['gender_distribution'] ?? []);
                if (($gender['female'] ?? 0) > 0 || ($gender['male'] ?? 0) > 0) {
                    $audienceParts[] = sprintf('Demografi IG: %d%% perempuan, %d%% laki-laki', (int) ($gender['female'] ?? 0), (int) ($gender['male'] ?? 0));
                }
            }

            return [
                'connected' => (bool) $conn->connected,
                'username' => trim((string) ($conn->username ?? '')),
                'name' => trim((string) ($conn->name ?? '')),
                'page_name' => trim((string) ($conn->page_name ?? '')),
                'biography' => trim((string) ($conn->biography ?? '')),
                'audience_summary' => implode('. ', $audienceParts),
            ];
        } catch (Throwable) {
            return $empty;
        }
    }

    /**
     * @return list<array{key: string, label: string}>
     */
    private function activePillars(): array
    {
        try {
            if (! Schema::hasTable('content_pillars')) {
                return [];
            }

            return array_values(array_map(
                static fn (array $pillar): array => [
                    'key' => (string) $pillar['key'],
                    'label' => (string) $pillar['label'],
                ],
                ContentPillar::options()
            ));
        } catch (Throwable) {
            return [];
        }
    }

    /**
     * @return array{count: int, top_titles: list<string>, top_formats: list<string>, hashtags: list<string>}
     */
    private function contentSignals(): array
    {
        $empty = [
            'count' => 0,
            'top_titles' => [],
            'top_formats' => [],
            'hashtags' => [],
        ];

        try {
            if (! Schema::hasTable('content_items')) {
                return $empty;
            }

            $items = ContentItem::query()
                ->select(['title', 'caption', 'format', 'pillar', 'reach', 'likes', 'comments_count', 'shares', 'saves', 'metrics_synced_at'])
                ->orderByRaw('CASE WHEN metrics_synced_at IS NOT NULL THEN 0 ELSE 1 END')
                ->orderByRaw('(COALESCE(likes, 0) + COALESCE(comments_count, 0) + COALESCE(shares, 0) + COALESCE(saves, 0)) DESC')
                ->latest('updated_at')
                ->limit(12)
                ->get();

            if ($items->isEmpty()) {
                return $empty;
            }

            $topTitles = $items
                ->pluck('title')
                ->map(static fn ($title): string => trim((string) $title))
                ->filter(static fn (string $title): bool => mb_strlen($title) >= 6)
                ->unique()
                ->take(5)
                ->values()
                ->all();

            $topFormats = $items
                ->pluck('format')
                ->map(static fn ($fmt): string => trim((string) $fmt))
                ->filter(static fn (string $fmt): bool => $fmt !== '')
                ->countBy()
                ->sortDesc()
                ->keys()
                ->take(3)
                ->values()
                ->all();

            $hashtags = [];
            foreach ($items as $item) {
                $caption = (string) ($item->caption ?? '');
                if ($caption !== '' && preg_match_all('/#([\p{L}\p{N}_]{3,35})/u', $caption, $matches)) {
                    foreach ($matches[1] as $tag) {
                        $lower = mb_strtolower($tag);
                        $hashtags[$lower] = ($hashtags[$lower] ?? 0) + 1;
                    }
                }
            }
            arsort($hashtags);

            return [
                'count' => $items->count(),
                'top_titles' => $topTitles,
                'top_formats' => $topFormats,
                'hashtags' => array_slice(array_keys($hashtags), 0, 10),
            ];
        } catch (Throwable) {
            return $empty;
        }
    }

    /**
     * Filter out pure emoji / punctuation-only display names when deriving fallbacks.
     */
    private function cleanMeaningfulText(string $text): string
    {
        $trimmed = trim($text);
        if ($trimmed === '') {
            return '';
        }

        return preg_match('/[\p{L}\p{N}]{2,}/u', $trimmed) === 1 ? $trimmed : '';
    }

    /**
     * @return list<string>
     */
    private function splitKeywords(string $raw): array
    {
        if (trim($raw) === '') {
            return [];
        }

        return array_values(array_filter(array_map(
            static fn (string $part): string => trim($part),
            preg_split('/[,\n;]+/', $raw) ?: []
        )));
    }
}
