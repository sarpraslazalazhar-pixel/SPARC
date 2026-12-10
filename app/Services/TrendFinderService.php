<?php

namespace App\Services;

use App\Models\AiSetting;
use App\Models\ContentPillar;
use App\Models\TrendInsight;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Prism\Prism\Exceptions\PrismException;
use Prism\Prism\Exceptions\PrismProviderOverloadedException;
use Prism\Prism\Exceptions\PrismRateLimitedException;
use Prism\Prism\Facades\Prism;
use Prism\Prism\Schema\ArraySchema;
use Prism\Prism\Schema\EnumSchema;
use Prism\Prism\Schema\NumberSchema;
use Prism\Prism\Schema\ObjectSchema;
use Prism\Prism\Schema\StringSchema;
use Prism\Prism\Structured\PendingRequest as StructuredPendingRequest;
use Prism\Prism\Structured\Response as StructuredResponse;
use Prism\Prism\Text\Response as TextResponse;
use Prism\Prism\ValueObjects\ProviderTool;
use Prism\Prism\ValueObjects\Usage;
use Throwable;

/**
 * Discovers social content trends tailored to the active SPARC account theme.
 *
 * Uses Gemini Google Search grounding when provider is `gemini`, and falls back to
 * live Indonesian public RSS feeds (hybrid_rss) or account-grounded AI curation
 * (ai_curated) when using OpenAI-compatible gateways.
 */
class TrendFinderService
{
    public const MAX_TRENDS = 24;

    public const BATCH_LIMIT = 15;

    public const TTL_DAYS = 7;

    public const RETENTION_DAYS = 14;

    public const CATEGORIES = [
        TrendInsight::CATEGORY_FORMAT,
        TrendInsight::CATEGORY_TOPIC,
        TrendInsight::CATEGORY_HASHTAG,
        TrendInsight::CATEGORY_AUDIO,
        TrendInsight::CATEGORY_NEWS,
    ];

    public const MOMENTUMS = [
        TrendInsight::MOMENTUM_RISING,
        TrendInsight::MOMENTUM_STEADY,
        TrendInsight::MOMENTUM_DECLINING,
    ];

    public const FORMATS = [
        'reels_shorts',
        'carousel_feed',
        'single_feed',
    ];

    public function __construct(
        private readonly AccountThemeService $accountTheme,
        private readonly PublicTrendFeedService $publicFeeds,
        private readonly UrlSafetyValidator $urlValidator,
    ) {}

    /**
     * Check whether the active AI provider has credentials configured for Prism.
     */
    public function isConfigured(): bool
    {
        return (bool) config('prism.providers.'.AiSetting::provider().'.api_key');
    }

    /**
     * Fetch trends grounded for the active account theme, embed them, and upsert by title hash.
     *
     * @return int Number of trends saved (created or refreshed).
     */
    public function fetchAndStore(?string $focusPillar = null, ?string $focusTopic = null): int
    {
        $cleanPillar = $this->normalizeFocusPillar($focusPillar);
        $cleanTopic = trim((string) $focusTopic);
        $searchFocus = $this->formatSearchFocus($cleanPillar, $cleanTopic);
        $activePillars = $this->activePillarKeys();

        $provider = AiSetting::provider();
        $sources = [];
        $answer = '';
        $groundingMode = TrendInsight::MODE_GEMINI_SEARCH;
        $usages = [];
        $searchCooldownKey = 'traceapu:gemini_search_cooldown:'.md5($this->model());
        $useHybridFallback = $provider !== AiSetting::PROVIDER_GEMINI || (bool) Cache::get($searchCooldownKey, false);

        if (! $useHybridFallback) {
            try {
                $grounded = $this->executeGeminiSearch($cleanPillar, $cleanTopic);
                $sources = $this->extractSources((array) $grounded->additionalContent);
                $answer = trim($grounded->text);

                if ($answer !== '') {
                    $usages[] = $grounded->usage;

                    $structuredResult = $this->requestStructured(
                        $provider,
                        $this->schema($activePillars),
                        $this->normalizationPrompt($answer, $sources, $cleanPillar, $cleanTopic),
                    );
                    $structuredData = $structuredResult['structured'];
                    $usages[] = $structuredResult['usage'];
                } else {
                    $useHybridFallback = true;
                }
            } catch (Throwable $exception) {
                if (
                    $exception instanceof PrismRateLimitedException
                    || str_contains($exception->getMessage(), '429')
                    || stripos($exception->getMessage(), 'quota') !== false
                    || stripos($exception->getMessage(), 'RESOURCE_EXHAUSTED') !== false
                ) {
                    Cache::put($searchCooldownKey, true, now()->addMinutes(30));
                }

                Log::warning('Gemini google_search grounding failed; falling back to hybrid RSS/curated mode.', [
                    'model' => $this->model(),
                    'error' => $exception->getMessage(),
                ]);
                $useHybridFallback = true;
            }
        }

        if ($useHybridFallback) {
            $keywords = $this->accountTheme->searchKeywords($cleanPillar, $cleanTopic);
            $feed = $this->publicFeeds->fetch($keywords);
            $sources = $feed['sources'];
            $answer = $this->publicFeeds->formatReport($feed['items']);
            $groundingMode = $feed['items'] !== []
                ? TrendInsight::MODE_HYBRID_RSS
                : TrendInsight::MODE_AI_CURATED;

            $structuredResult = $this->requestStructured(
                $provider,
                $this->schema($activePillars),
                $this->hybridNormalizationPrompt($answer, $sources, $cleanPillar, $cleanTopic),
                $this->groundingPrompt($cleanPillar, $cleanTopic),
            );
            $structuredData = $structuredResult['structured'];
            $usages[] = $structuredResult['usage'];
            if ($answer === '') {
                $answer = 'Mode kurasi internal berdasarkan profil akun dan pilar konten aktif.';
            }
        }

        $trends = $this->normalize(
            $structuredData,
            $sources,
            $activePillars,
            $cleanPillar,
            $searchFocus,
            $groundingMode
        );

        $this->pruneExpired();

        $corpus = app(TraceApuCorpusService::class);
        $embedInputs = array_map(
            static fn (array $trend): string => $trend['title'].'. '.$trend['summary'],
            $trends
        );

        try {
            $batchEmbeddings = $corpus->embedMany($embedInputs);
        } catch (Throwable) {
            $batchEmbeddings = [];
        }

        $saved = 0;
        $embeddingsAvailable = true;

        foreach ($trends as $index => $trend) {
            $embedding = $batchEmbeddings[$index] ?? null;

            if ($embedding === null && $batchEmbeddings === [] && $embeddingsAvailable) {
                $embedding = $corpus->embed($embedInputs[$index]);
                if ($embedding === null) {
                    $embeddingsAvailable = false;
                }
            }

            if (is_array($embedding)) {
                $embedding = array_map(static fn (float $value): float => round($value, 6), $embedding);
            }

            TrendInsight::updateOrCreate(
                ['title_hash' => md5(mb_strtolower(trim($trend['title'])))],
                [
                    ...$trend,
                    'embedding' => $embedding,
                    'raw' => $answer,
                    'usage' => $this->usage(...$usages),
                    'refreshed_at' => now(),
                    'expires_at' => now()->addDays(self::TTL_DAYS),
                    'dismissed_at' => null,
                ]
            );

            $saved++;
        }

        return $saved;
    }

    /**
     * Get the active trends ordered by newest batch and relevance for the UI.
     *
     * @return Collection<int, TrendInsight>
     */
    public function latest(int $limit = self::MAX_TRENDS, ?string $pillar = null, ?string $category = null): Collection
    {
        $rows = TrendInsight::query()
            ->active()
            ->when($category !== null && $category !== '' && $category !== 'all', static fn ($q) => $q->where('category', $category))
            ->orderByDesc('refreshed_at')
            ->orderByDesc('relevance_score')
            ->get();

        if ($pillar !== null && $pillar !== '' && $pillar !== 'all') {
            $rows = $rows->filter(static fn (TrendInsight $trend): bool => in_array($pillar, (array) ($trend->recommended_pillars ?? []), true));
        }

        return $rows->take($limit)->values();
    }

    /**
     * Flattened hook ideas from active trends for the Trends sidebar and Studio Hook Bank.
     *
     * @param  string|null  $category  Optional trend category filter (format/topic/hashtag/audio/news).
     * @return list<array{id: string, trend_id: int, category: string, text: string, rationale: string, trend: string, recommended_pillars: list<string>, recommended_format: string|null}>
     */
    public function hookIdeas(?string $category = null, int $limit = 16): array
    {
        return $this->latest(self::MAX_TRENDS, null, $category)
            ->flatMap(static fn (TrendInsight $trend) => collect((array) $trend->hook_ideas)->map(static fn ($idea): array => [
                'id' => 't'.$trend->id.'-'.substr(md5((string) ($idea['hook'] ?? '')), 0, 8),
                'trend_id' => (int) $trend->id,
                'category' => 'Tren · '.$trend->category,
                'text' => (string) ($idea['hook'] ?? ''),
                'rationale' => (string) ($idea['rationale'] ?? ''),
                'trend' => (string) $trend->title,
                'recommended_pillars' => array_values(array_map('strval', (array) ($trend->recommended_pillars ?? []))),
                'recommended_format' => $trend->recommended_format ? (string) $trend->recommended_format : null,
            ]))
            ->filter(static fn (array $hook): bool => $hook['text'] !== '')
            ->take($limit)
            ->values()
            ->all();
    }

    /**
     * Get the most recent refresh time across active stored trends.
     */
    public function lastRefreshed(): ?Carbon
    {
        $value = TrendInsight::query()->active()->max('refreshed_at')
            ?? TrendInsight::query()->max('refreshed_at');

        return $value !== null ? Carbon::parse($value) : null;
    }

    /**
     * JSON schema contract for structured trend normalization.
     *
     * @param  list<string>  $activePillars
     */
    protected function schema(array $activePillars = []): ObjectSchema
    {
        $hookIdea = new ObjectSchema(
            name: 'hook_idea',
            description: 'Satu hook siap pakai beserta alasan mengapa hook tersebut efektif.',
            properties: [
                new StringSchema('hook', 'Teks hook pembuka siap pakai, maksimal 15 kata.'),
                new StringSchema('rationale', 'Alasan singkat mengapa hook tersebut efektif untuk audiens akun ini.'),
            ],
            requiredFields: ['hook', 'rationale'],
        );

        $pillarSchema = $activePillars !== []
            ? new EnumSchema('pillar', 'Kunci pilar konten akun.', $activePillars)
            : new StringSchema('pillar', 'Kunci pilar konten.');

        $trend = new ObjectSchema(
            name: 'trend',
            description: 'Satu tren konten media sosial yang relevan dengan profil dan pilar akun.',
            properties: [
                new StringSchema('title', 'Judul tren yang ringkas dan spesifik, maksimal 10 kata.'),
                new StringSchema('summary', 'Ringkasan tren dan cara relevan menerapkannya pada akun ini dalam 1-2 kalimat singkat.'),
                new EnumSchema('category', 'Kategori tren.', self::CATEGORIES),
                new EnumSchema('momentum', 'Arah momentum tren.', self::MOMENTUMS),
                new NumberSchema('relevance_score', 'Skor relevansi terhadap profil akun dan pilar konten aktif, 0-100.', minimum: 0, maximum: 100),
                new ArraySchema('recommended_pillars', '1-2 kunci pilar konten paling cocok dari daftar pilar akun.', $pillarSchema),
                new EnumSchema('recommended_format', 'Format konten yang paling cocok.', self::FORMATS),
                new ArraySchema('hook_ideas', 'Dua alternatif hook pembuka untuk memanfaatkan tren ini.', $hookIdea),
                new ArraySchema('content_ideas', 'Dua ide eksekusi konten konkret dan ringkas (maksimal 18 kata per ide).', new StringSchema('item', 'Satu ide konten.')),
                new ArraySchema('source_ids', 'Opsional: maksimal 3 kode sumber persis dari daftar (contoh: S1, S2). Kosongkan [] jika tidak merujuk item tertentu.', new StringSchema('id', 'Kode sumber seperti S1.')),
            ],
            requiredFields: [
                'title',
                'summary',
                'category',
                'momentum',
                'relevance_score',
                'recommended_pillars',
                'recommended_format',
                'hook_ideas',
                'content_ideas',
            ],
        );

        return new ObjectSchema(
            name: 'trend_search',
            description: 'Hasil kurasi tren konten media sosial yang relevan dengan profil akun.',
            properties: [
                new ArraySchema('trends', '6 hingga 8 tren paling relevan saat ini.', $trend),
            ],
            requiredFields: ['trends'],
        );
    }

    /**
     * Stage 1 system prompt grounded in the active account profile and content pillars.
     */
    protected function groundingPrompt(?string $focusPillar = null, string $focusTopic = ''): string
    {
        $lines = [
            'Kamu adalah analis tren media sosial Indonesia untuk SPARC.',
            $this->accountTheme->promptBlock(),
            '',
            'Tugas: identifikasi tren konten media sosial terkini di Indonesia (format video Reels/TikTok, topik ramai, hashtag relevan, audio populer, dan berita/momentum publik) yang dapat diadaptasi secara organik oleh akun di atas.',
        ];

        if ($focusPillar !== null) {
            $lines[] = 'Prioritas utama pencarian kali ini: pilar konten "'.$focusPillar.'".';
        }

        if ($focusTopic !== '') {
            $lines[] = 'Fokus kata kunci / topik tambahan dari pengguna: "'.$focusTopic.'".';
        }

        $lines[] = 'Hindari tren yang bertentangan dengan daftar topik yang harus dihindari akun.';
        $lines[] = 'Pilih 6 hingga 8 tren paling relevan, beragam kategori, dan langsung actionable.';

        return implode("\n", $lines);
    }

    protected function userSearchPrompt(?string $focusPillar = null, string $focusTopic = ''): string
    {
        $profile = $this->accountTheme->profile();
        $parts = ['Cari tren konten media sosial Indonesia terbaru untuk akun '.$profile['resolved_name']];

        if ($focusPillar !== null) {
            $parts[] = 'khusus untuk pilar '.$focusPillar;
        }
        if ($focusTopic !== '') {
            $parts[] = 'dengan fokus topik "'.$focusTopic.'"';
        }

        return implode(' ', $parts).' hari ini. Sertakan URL sumber nyata dari hasil pencarian.';
    }

    /**
     * Deduplicated web sources reported by Gemini grounding metadata.
     *
     * @param  array<string, mixed>  $additionalContent
     * @return list<array{title: string, url: string}>
     */
    protected function extractSources(array $additionalContent): array
    {
        $sources = [];

        foreach ((array) ($additionalContent['citations'] ?? []) as $part) {
            foreach ((array) ($part->citations ?? []) as $citation) {
                $url = trim((string) ($citation->source ?? ''));

                if ($url === '' || ! str_starts_with($url, 'http')) {
                    continue;
                }

                $title = trim((string) ($citation->sourceTitle ?? ''));

                $sources[$url] = [
                    'title' => $title !== '' ? $title : $url,
                    'url' => $url,
                ];
            }
        }

        return array_values($sources);
    }

    /**
     * Stage 2 prompt for Gemini grounded answers.
     *
     * @param  list<array{title: string, url: string}>  $sources
     */
    protected function normalizationPrompt(
        string $answer,
        array $sources = [],
        ?string $focusPillar = null,
        string $focusTopic = ''
    ): string {
        $lines = [
            'Ubah laporan tren berikut menjadi JSON sesuai skema.',
            'Gunakan hanya tren yang muncul di laporan. Jangan menambah fakta atau URL baru.',
            'Petakan setiap tren ke recommended_pillars (pakai persis kunci pilar yang tersedia di skema) dan recommended_format.',
        ];

        if ($focusPillar !== null) {
            $lines[] = 'Utamakan keterkaitan dengan pilar: '.$focusPillar;
        }
        if ($focusTopic !== '') {
            $lines[] = 'Kaitkan dengan topik fokus: '.$focusTopic;
        }
        if ($sources !== []) {
            $lines[] = 'Daftar kode sumber terverifikasi (isi source_ids hanya memakai kode seperti S1, S2 jika cocok):';
            foreach ($sources as $index => $source) {
                $lines[] = '[S'.($index + 1).'] '.$source['title'];
            }
        }

        $lines[] = '';
        $lines[] = 'Laporan:';
        $lines[] = $answer;

        return implode("\n", $lines);
    }

    /**
     * Hybrid prompt for OpenAI-compatible gateways using fetched public RSS signals or internal curation.
     *
     * @param  list<array{title: string, url: string}>  $sources
     */
    protected function hybridNormalizationPrompt(
        string $feedReport,
        array $sources,
        ?string $focusPillar = null,
        string $focusTopic = ''
    ): string {
        $lines = [
            'Susun 6 hingga 8 rekomendasi tren konten media sosial Indonesia yang paling relevan dengan Profil & Tema Akun Aktif.',
            'Jaga tiap ringkasan tetap padat (1-2 kalimat) agar output ringkas dan utuh. Setiap tren wajib menyertakan 2 hook_ideas siap pakai dan 2 content_ideas singkat.',
            'Petakan recommended_pillars memakai persis kunci pilar aktif di skema, dan tentukan recommended_format (reels_shorts, carousel_feed, atau single_feed).',
            'Kembalikan objek JSON langsung dengan key root "trends" (jangan membungkus dalam key "type" atau "properties").',
        ];

        if ($focusPillar !== null) {
            $lines[] = 'Fokus pilar yang diminta pengguna: '.$focusPillar;
        }
        if ($focusTopic !== '') {
            $lines[] = 'Fokus kata kunci / momentum yang diminta pengguna: '.$focusTopic;
        }

        if ($feedReport !== '' && $sources !== []) {
            $lines[] = '';
            $lines[] = 'Gunakan sinyal tren dan berita publik aktual berikut sebagai landasan topik (padukan antara tren format/audio sosial media dengan momentum berita yang relevan bagi tema akun).';
            $lines[] = 'Untuk source_ids, HANYA boleh memilih kode sumber persis (mis. ["S1", "S4"]) dari daftar di bawah; kosongkan [] jika tren bersifat format/evergreen tanpa berita spesifik.';
            $lines[] = '';
            $lines[] = $feedReport;
        } else {
            $lines[] = '';
            $lines[] = 'Feed web eksternal tidak tersedia saat ini. Susun tren format, topik evergreen-musiman, dan pendekatan hook berbasis profil akun serta pilar konten aktif. Kosongkan source_ids ([]).';
        }

        return implode("\n", $lines);
    }

    /**
     * Normalize the grounded model output and citations into a stable trend shape.
     *
     * @param  array<string, mixed>  $result
     * @param  list<array{title: string, url: string}>  $sources
     * @param  list<string>  $activePillars
     * @return list<array<string, mixed>>
     */
    protected function normalize(
        array $result,
        array $sources,
        array $activePillars = [],
        ?string $focusPillar = null,
        ?string $searchFocus = null,
        string $groundingMode = TrendInsight::MODE_GEMINI_SEARCH
    ): array {
        $rawTrends = $result['trends'] ?? null;
        if (! is_array($rawTrends) && isset($result['properties']) && is_array($result['properties'])) {
            $rawTrends = $result['properties']['trends'] ?? [];
        }

        return collect((array) $rawTrends)
            ->map(fn ($trend): array => $this->normalizeTrend(
                (array) $trend,
                $sources,
                $activePillars,
                $focusPillar,
                $searchFocus,
                $groundingMode
            ))
            ->filter(fn (array $trend): bool => $trend['title'] !== '')
            ->slice(0, self::BATCH_LIMIT)
            ->values()
            ->all();
    }

    /**
     * Normalize a single trend entry, falling back to safe defaults on invalid values.
     *
     * @param  array<string, mixed>  $trend
     * @param  list<array{title: string, url: string}>  $sources
     * @param  list<string>  $activePillars
     * @return array<string, mixed>
     */
    protected function normalizeTrend(
        array $trend,
        array $sources,
        array $activePillars,
        ?string $focusPillar,
        ?string $searchFocus,
        string $groundingMode
    ): array {
        $title = mb_substr(trim((string) ($trend['title'] ?? '')), 0, 250);
        $rawCategory = trim((string) ($trend['category'] ?? ''));
        $rawMomentum = trim((string) ($trend['momentum'] ?? ''));

        $category = in_array($rawCategory, self::CATEGORIES, true)
            ? $rawCategory
            : TrendInsight::CATEGORY_TOPIC;

        $momentum = in_array($rawMomentum, self::MOMENTUMS, true)
            ? $rawMomentum
            : TrendInsight::MOMENTUM_STEADY;

        $recommendedPillars = array_values(array_unique(array_filter(
            array_map(static fn ($p): string => trim((string) $p), (array) ($trend['recommended_pillars'] ?? [])),
            static fn (string $p): bool => $p !== '' && ($activePillars === [] || in_array($p, $activePillars, true))
        )));

        if ($recommendedPillars === [] && $focusPillar !== null && ($activePillars === [] || in_array($focusPillar, $activePillars, true))) {
            $recommendedPillars = [$focusPillar];
        } elseif ($recommendedPillars === [] && $activePillars !== []) {
            $recommendedPillars = [$activePillars[0]];
        }

        $rawFormat = trim((string) ($trend['recommended_format'] ?? ''));
        $recommendedFormat = in_array($rawFormat, self::FORMATS, true)
            ? $rawFormat
            : (in_array($category, [TrendInsight::CATEGORY_FORMAT, TrendInsight::CATEGORY_AUDIO], true)
                ? 'reels_shorts'
                : 'carousel_feed');

        $selectedRefs = array_merge(
            (array) ($trend['source_ids'] ?? []),
            (array) ($trend['source_urls'] ?? [])
        );
        $resolvedSources = $this->resolveTrendSources($selectedRefs, $sources, $groundingMode);

        return [
            'title' => $title,
            'summary' => trim((string) ($trend['summary'] ?? '')),
            'category' => $category,
            'momentum' => $momentum,
            'relevance_score' => max(0, min(100, (int) round((float) ($trend['relevance_score'] ?? 0)))),
            'hook_ideas' => collect((array) ($trend['hook_ideas'] ?? []))
                ->map(static fn ($idea): array => [
                    'hook' => trim((string) ($idea['hook'] ?? '')),
                    'rationale' => trim((string) ($idea['rationale'] ?? '')),
                ])
                ->filter(static fn (array $idea): bool => $idea['hook'] !== '')
                ->values()
                ->all(),
            'content_ideas' => $this->stringList($trend['content_ideas'] ?? []),
            'recommended_pillars' => array_slice($recommendedPillars, 0, 3),
            'recommended_format' => $recommendedFormat,
            'search_focus' => $searchFocus,
            'grounding_mode' => $groundingMode,
            'sources' => $resolvedSources,
        ];
    }

    /**
     * Match model-selected source IDs (`S1`, `S2`) or exact URLs strictly against verified grounded sources.
     *
     * @param  list<mixed>  $selectedRefs
     * @param  list<array{title: string, url: string}>  $allowedSources
     * @return list<array{title: string, url: string}>
     */
    protected function resolveTrendSources(array $selectedRefs, array $allowedSources, string $groundingMode): array
    {
        if ($groundingMode === TrendInsight::MODE_AI_CURATED || $allowedSources === []) {
            return [];
        }

        $indexedByUrl = [];
        $indexedById = [];
        foreach (array_values($allowedSources) as $index => $source) {
            $url = trim((string) ($source['url'] ?? ''));
            if ($url !== '' && $this->urlValidator->isSafeHttpUrl($url)) {
                $entry = [
                    'title' => trim((string) ($source['title'] ?? '')) ?: $url,
                    'url' => $url,
                ];
                $indexedByUrl[$url] = $entry;
                $indexedById['S'.($index + 1)] = $entry;
            }
        }

        if ($indexedByUrl === []) {
            return [];
        }

        $matched = [];
        foreach ($selectedRefs as $candidate) {
            $raw = trim((string) $candidate);
            if ($raw === '') {
                continue;
            }

            $normalizedCode = strtoupper(trim($raw, "[] \t\n\r"));
            if (isset($indexedById[$normalizedCode])) {
                $entry = $indexedById[$normalizedCode];
                $matched[$entry['url']] = $entry;

                continue;
            }

            if (isset($indexedByUrl[$raw])) {
                $matched[$raw] = $indexedByUrl[$raw];
            }
        }

        if ($matched !== []) {
            return array_values(array_slice($matched, 0, 4));
        }

        // Preserve Gemini citations when Stage 2 omits explicit per-trend source references.
        return $groundingMode === TrendInsight::MODE_GEMINI_SEARCH
            ? array_values(array_slice($indexedByUrl, 0, 4))
            : [];
    }

    /**
     * Execute a structured Prism call with generous token headroom and recover complete
     * trend entries if an OpenAI-compatible gateway truncates mid-response.
     *
     * @return array{structured: array<string, mixed>, usage: ?Usage}
     */
    protected function requestStructured(
        string $provider,
        ObjectSchema $schema,
        string $prompt,
        ?string $systemPrompt = null
    ): array {
        $request = Prism::structured()
            ->using($provider, $this->model())
            ->withSchema($schema)
            ->withPrompt($prompt)
            ->withMaxTokens(8192)
            ->withClientOptions(['timeout' => $this->timeout()]);

        if ($systemPrompt !== null && trim($systemPrompt) !== '') {
            $request = $request->withSystemPrompt($systemPrompt);
        }

        try {
            $structured = $this->executeStructuredWithRetry($request);

            return [
                'structured' => (array) ($structured->structured ?? []),
                'usage' => $structured->usage,
            ];
        } catch (PrismException $exception) {
            $recovered = $this->recoverTrendsFromException($exception);
            if ($recovered !== null) {
                Log::warning('TrendFinderService recovered trends from truncated/wrapped structured payload.', [
                    'provider' => $provider,
                    'recovered_count' => count($recovered['trends']),
                ]);

                return [
                    'structured' => $recovered,
                    'usage' => null,
                ];
            }

            throw $exception;
        }
    }

    protected function executeStructuredWithRetry(StructuredPendingRequest $request): StructuredResponse
    {
        try {
            return $this->executeStructuredRequest($request);
        } catch (PrismProviderOverloadedException) {
            usleep(1_200_000);

            return $this->executeStructuredRequest($request);
        }
    }

    protected function executeStructuredRequest(StructuredPendingRequest $request): StructuredResponse
    {
        return $request->asStructured();
    }

    protected function executeGeminiSearch(?string $cleanPillar, string $cleanTopic): TextResponse
    {
        return Prism::text()
            ->using(AiSetting::PROVIDER_GEMINI, $this->model())
            ->withProviderTools([new ProviderTool(type: 'google_search')])
            ->withSystemPrompt($this->groundingPrompt($cleanPillar, $cleanTopic))
            ->withPrompt($this->userSearchPrompt($cleanPillar, $cleanTopic))
            ->withMaxTokens(2048)
            ->withClientOptions(['timeout' => min(30, $this->timeout())])
            ->asText();
    }

    /**
     * Recover complete trend objects from Prism's decode failure payload (e.g. when a local
     * gateway hits its completion token limit partway through the last trend entry).
     *
     * @return array{trends: list<array<string, mixed>>}|null
     */
    protected function recoverTrendsFromException(Throwable $exception): ?array
    {
        $message = $exception->getMessage();
        $marker = 'Received:';
        $pos = strpos($message, $marker);
        if ($pos === false) {
            return null;
        }

        $raw = trim(substr($message, $pos + strlen($marker)));
        if (preg_match('/```(?:json)?\s*(.+?)\s*```/s', $raw, $match) === 1) {
            $raw = trim($match[1]);
        }

        $decoded = json_decode($raw, true);
        if (is_array($decoded)) {
            $trends = $decoded['trends'] ?? ($decoded['properties']['trends'] ?? null);
            if (is_array($trends) && $trends !== []) {
                return ['trends' => array_values(array_filter($trends, 'is_array'))];
            }
        }

        if (preg_match('/"trends"\s*:\s*\[/u', $raw, $match, PREG_OFFSET_CAPTURE) !== 1) {
            return null;
        }

        $startIndex = (int) $match[0][1] + strlen($match[0][0]);
        $length = strlen($raw);
        $inString = false;
        $escaped = false;
        $depth = 0;
        $objectStart = null;
        $recovered = [];

        for ($i = $startIndex; $i < $length; $i++) {
            $ch = $raw[$i];

            if ($inString) {
                if ($escaped) {
                    $escaped = false;
                } elseif ($ch === '\\') {
                    $escaped = true;
                } elseif ($ch === '"') {
                    $inString = false;
                }

                continue;
            }

            if ($ch === '"') {
                $inString = true;

                continue;
            }

            if ($ch === '{') {
                if ($depth === 0) {
                    $objectStart = $i;
                }
                $depth++;
            } elseif ($ch === '}') {
                $depth--;
                if ($depth === 0 && $objectStart !== null) {
                    $item = json_decode(substr($raw, $objectStart, $i - $objectStart + 1), true);
                    if (is_array($item) && isset($item['title'])) {
                        $recovered[] = $item;
                    }
                    $objectStart = null;
                }
            } elseif ($ch === ']' && $depth === 0) {
                break;
            }
        }

        return $recovered !== [] ? ['trends' => $recovered] : null;
    }

    /**
     * Delete trends that have not been refreshed within the retention window.
     */
    protected function pruneExpired(): void
    {
        TrendInsight::query()
            ->where('refreshed_at', '<', now()->subDays(self::RETENTION_DAYS))
            ->delete();
    }

    /**
     * Total tokens spent across stages, stored for quota accounting.
     *
     * @return array{prompt: int, completion: int}
     */
    protected function usage(?Usage ...$usages): array
    {
        $valid = array_filter($usages, static fn (?Usage $u): bool => $u instanceof Usage);

        return [
            'prompt' => array_sum(array_map(static fn (Usage $usage): int => $usage->promptTokens, $valid)),
            'completion' => array_sum(array_map(static fn (Usage $usage): int => $usage->completionTokens, $valid)),
        ];
    }

    /**
     * Coerce a mixed list into a clean list of non-empty strings.
     *
     * @return list<string>
     */
    protected function stringList(mixed $list): array
    {
        return collect((array) $list)
            ->map(static fn ($item): string => trim((string) $item))
            ->filter(static fn (string $item): bool => $item !== '')
            ->values()
            ->all();
    }

    /**
     * @return list<string>
     */
    protected function activePillarKeys(): array
    {
        try {
            if (Schema::hasTable('content_pillars')) {
                $keys = array_values(array_map(
                    static fn (array $pillar): string => (string) $pillar['key'],
                    ContentPillar::options()
                ));

                if ($keys !== []) {
                    return $keys;
                }
            }
        } catch (Throwable) {
            // Fall back safely when running isolated tests before migrations.
        }

        return ['edukasi', 'program', 'inspirasi', 'event', 'pengumuman'];
    }

    private function normalizeFocusPillar(?string $pillar): ?string
    {
        $clean = trim((string) $pillar);
        if ($clean === '' || $clean === 'all') {
            return null;
        }

        return mb_substr($clean, 0, 60);
    }

    private function formatSearchFocus(?string $pillar, string $topic): ?string
    {
        $parts = array_filter([
            $pillar !== null ? 'pilar:'.$pillar : null,
            $topic !== '' ? $topic : null,
        ]);

        return $parts !== [] ? mb_substr(implode(' · ', $parts), 0, 120) : null;
    }

    protected function model(): string
    {
        return (string) config('services.gemini.model', 'gemini-2.5-flash');
    }

    protected function timeout(): int
    {
        return (int) config('services.gemini.timeout', 120);
    }
}
