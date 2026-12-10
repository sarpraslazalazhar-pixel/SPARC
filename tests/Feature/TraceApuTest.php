<?php

namespace Tests\Feature;

use App\Models\AiSetting;
use App\Models\ContentItem;
use App\Models\InstagramConnection;
use App\Models\TrendInsight;
use App\Models\User;
use App\Services\AccountThemeService;
use App\Services\PublicTrendFeedService;
use App\Services\TraceApuCorpusService;
use App\Services\TraceApuService;
use App\Services\TraceApuToolRegistry;
use App\Services\TrendFinderService;
use App\Services\UrlSafetyValidator;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Mockery;
use Prism\Prism\Enums\FinishReason;
use Prism\Prism\Exceptions\PrismException;
use Prism\Prism\Exceptions\PrismRateLimitedException;
use Prism\Prism\Facades\Prism;
use Prism\Prism\Structured\PendingRequest as StructuredPendingRequest;
use Prism\Prism\Structured\Response as StructuredResponse;
use Prism\Prism\Testing\StructuredResponseFake;
use Prism\Prism\Testing\TextResponseFake;
use Prism\Prism\Testing\TextStepFake;
use Prism\Prism\Text\Response as TextResponse;
use Prism\Prism\Text\ResponseBuilder;
use Prism\Prism\ValueObjects\Meta;
use Prism\Prism\ValueObjects\ToolCall;
use Prism\Prism\ValueObjects\ToolResult;
use Prism\Prism\ValueObjects\Usage;
use Tests\TestCase;

class TraceApuTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('prism.providers.gemini.api_key', 'test-key');
        Cache::flush();

        $user = User::factory()->create([
            'role' => 'admin',
            'primary_role' => 'admin',
        ]);
        $this->actingAs($user);
        $this->withoutMiddleware(PreventRequestForgery::class);
    }

    /**
     * Embeddings are stubbed: deterministic vectors keep retrieval assertions stable.
     */
    private function fakeCorpus(): void
    {
        $corpus = Mockery::mock(TraceApuCorpusService::class);
        $corpus->shouldReceive('embed')->andReturn([1.0, 0.0])->byDefault();
        $corpus->shouldReceive('embedMany')->andReturnUsing(
            static fn (array $texts): array => array_fill(0, count($texts), [1.0, 0.0])
        )->byDefault();
        $corpus->shouldReceive('scopedItems')->andReturn(collect())->byDefault();
        $corpus->shouldReceive('contextBlock')->andReturn('Konteks workspace SPARC (uji).');
        $corpus->shouldReceive('activeTrends')->andReturn(collect())->byDefault();
        $corpus->shouldReceive('lastRefreshed')->andReturn(null);
        $corpus->shouldReceive('findItem')->andReturnUsing(
            static fn (string $reference): ?ContentItem => ContentItem::query()->where('content_id', $reference)->orWhere('id', (int) $reference)->first()
        );

        $this->app->instance(TraceApuCorpusService::class, $corpus);
    }

    private function structuredTrendPayload(): array
    {
        return [
            'trends' => [
                [
                    'title' => 'Format POV edukasi singkat',
                    'summary' => 'Video POV 15 detik sedang ramai.',
                    'category' => 'format',
                    'momentum' => 'rising',
                    'relevance_score' => 132,
                    'hook_ideas' => [
                        ['hook' => 'Kamu pernah lihat ini?', 'rationale' => 'Pertanyaan membuka rasa ingin tahu.'],
                        ['hook' => '', 'rationale' => 'Hook kosong dibuang.'],
                    ],
                    'content_ideas' => ['POV petugas melayani warga'],
                ],
                [
                    'title' => '   ',
                    'category' => 'tidak-dikenal',
                    'momentum' => 'melayang',
                    'relevance_score' => -5,
                ],
            ],
        ];
    }

    public function test_trend_search_normalizes_dedupes_and_embeds(): void
    {
        $this->fakeCorpus();

        Prism::fake([
            TextResponseFake::make()->withText('Tren: format POV edukasi singkat. Sumber: https://example.com/trend'),
            StructuredResponseFake::make()->withStructured($this->structuredTrendPayload()),
        ]);

        $saved = $this->app->make(TrendFinderService::class)->fetchAndStore();

        $this->assertSame(1, $saved);

        $trend = TrendInsight::sole();
        $this->assertSame('Format POV edukasi singkat', $trend->title);
        $this->assertSame(100, $trend->relevance_score);
        $this->assertSame('rising', $trend->momentum);
        $this->assertCount(1, $trend->hook_ideas);
        $this->assertSame([1, 0], array_map('intval', $trend->embedding));
        $this->assertArrayHasKey('completion', $trend->usage);

        // Re-running with the same grounded titles must update, not duplicate.
        Prism::fake([
            TextResponseFake::make()->withText('Tren: format POV edukasi singkat ulang.'),
            StructuredResponseFake::make()->withStructured($this->structuredTrendPayload()),
        ]);

        $this->app->make(TrendFinderService::class)->fetchAndStore();

        $this->assertSame(1, TrendInsight::count());
    }

    public function test_trend_prune_removes_stale_rows(): void
    {
        $this->fakeCorpus();
        TrendInsight::factory()->create(['refreshed_at' => now()->subDays(20)]);

        Prism::fake([
            TextResponseFake::make()->withText('Tren: format POV edukasi singkat.'),
            StructuredResponseFake::make()->withStructured($this->structuredTrendPayload()),
        ]);

        $this->app->make(TrendFinderService::class)->fetchAndStore();

        $this->assertSame(1, TrendInsight::count());
        $this->assertSame('Format POV edukasi singkat', TrendInsight::sole()->title);
    }

    public function test_hook_ideas_flatten_active_trends(): void
    {
        TrendInsight::factory()->create([
            'category' => TrendInsight::CATEGORY_FORMAT,
            'hook_ideas' => [['hook' => 'Tiga kesalahan umum', 'rationale' => 'Angka menarik.']],
        ]);
        TrendInsight::factory()->expired()->create([
            'hook_ideas' => [['hook' => 'Hook kedaluwarsa', 'rationale' => 'Jangan tampil.']],
        ]);

        $topics = $this->app->make(TrendFinderService::class)->hookIdeas();

        $this->assertCount(1, $topics);
        $this->assertSame('Tiga kesalahan umum', $topics[0]['text']);
        $this->assertSame('Tren · format', $topics[0]['category']);
    }

    public function test_panel_returns_history_and_instructions(): void
    {
        $this->fakeCorpus();

        $service = $this->app->make(TraceApuService::class);
        $scope = $service->scopeFor('global', auth()->user());
        $service->appendTurn($scope, 'Halo', 'Halo juga');
        $service->saveInstructions($scope, ['persona' => 'Ringkas saja', 'rules' => ['Selalu sebut sumber', ' ']]);

        $this->getJson('/trace-apu/panel?scope=global')
            ->assertOk()
            ->assertJsonPath('configured', true)
            ->assertJsonPath('instructions.persona', 'Ringkas saja')
            ->assertJsonPath('instructions.rules', ['Selalu sebut sumber'])
            ->assertJsonCount(2, 'history');
    }

    public function test_panel_returns_503_free_payload_when_not_configured(): void
    {
        $this->fakeCorpus();
        config()->set('prism.providers.gemini.api_key', null);

        $this->getJson('/trace-apu/panel')
            ->assertOk()
            ->assertJsonPath('configured', false);

        $this->postJson('/trace-apu/chat', ['message' => 'Halo'])
            ->assertStatus(503)
            ->assertJsonPath('message', 'Layanan AI belum dikonfigurasi. Isi GEMINI_API_KEY terlebih dahulu.');
    }

    public function test_chat_streams_tool_activity_and_persists_turn(): void
    {
        $this->fakeCorpus();

        $content = ContentItem::factory()->create([
            'title' => 'Edukasi layanan publik',
            'caption' => 'Urus berkas kini 5 menit. #LayananPublik',
        ]);

        Prism::fake([
            TextResponseFake::make()->withText('Gunakan format POV 15 detik untuk konten edukasi.'),
        ]);

        $response = $this->post('/trace-apu/chat', ['message' => 'Tren apa yang cocok?', 'scope' => 'global']);

        $response->assertOk();
        $response->assertHeader('Content-Type', 'application/x-ndjson; charset=utf-8');

        $events = array_values(array_filter(explode("\n", trim($response->streamedContent()))));
        $this->assertNotEmpty($events);

        $last = json_decode((string) end($events), true);
        $this->assertSame('done', $last['type']);
        $this->assertStringContainsString('POV', (string) $last['answer']);

        $service = $this->app->make(TraceApuService::class);
        $history = $service->history($service->scopeFor('global', auth()->user()));

        $this->assertSame('user', $history[0]['role']);
        $this->assertSame('Tren apa yang cocok?', $history[0]['content']);
        $this->assertSame('assistant', $history[1]['role']);
        $this->assertSame([1, 0], array_map('intval', $content->embedForTraceApu()));
    }

    public function test_agent_tools_read_real_content_and_propose_caption(): void
    {
        $content = ContentItem::factory()->create([
            'title' => 'Tutorial pendaftaran online',
            'caption' => 'Urus berkas dengan cara lama.',
            'brief' => 'Panduan 3 langkah online.',
            'format' => 'reels_shorts',
            'pillar' => 'edukasi',
            'reach' => 1000,
            'likes' => 80,
            'comments_count' => 20,
            'metrics_synced_at' => now(),
        ]);
        $reference = (string) ($content->content_id ?: $content->getKey());

        $registry = $this->app->make(TraceApuToolRegistry::class);
        $tools = collect($registry->tools())->keyBy(fn ($tool): string => $tool->name());

        $search = $tools['search_content']->handle(query: 'pendaftaran online', limit: 3);
        $this->assertStringContainsString($reference, (string) $search);

        $brief = $tools['get_content']->handle(content_ref: $reference);
        $this->assertStringContainsString('Caption:', (string) $brief);
        $this->assertStringContainsString('Urus berkas dengan cara lama.', (string) $brief);
        $this->assertStringContainsString('Panduan 3 langkah online.', (string) $brief);

        $performance = json_decode((string) $tools['content_performance']->handle(), true);
        $this->assertSame(1, $performance['portfolio']['total']);
        $this->assertSame(100, $performance['top_performing'][0]['interactions']);
        $this->assertEqualsWithDelta(10.0, (float) $performance['portfolio']['avg_engagement_rate'], 0.01);

        $proposal = json_decode((string) $tools['suggest_caption']->handle(
            content_ref: $reference,
            caption: 'Urus berkas 3 langkah dari HP.',
            rationale: 'Lebih konkret.'
        ), true);
        $this->assertSame($reference, $proposal['content_ref']);
        $this->assertSame('Urus berkas 3 langkah dari HP.', $proposal['caption']);
    }

    public function test_chat_exposes_caption_suggestion_and_keeps_content_focus(): void
    {
        $this->fakeCorpus();

        $content = ContentItem::factory()->create([
            'title' => 'Pengumuman layanan',
            'caption' => 'Caption lama yang datar.',
        ]);
        $reference = (string) ($content->content_id ?: $content->getKey());

        $toolCall = new ToolCall(id: 'call_1', name: 'suggest_caption', arguments: [
            'content_ref' => $reference,
            'caption' => 'Caption baru yang lebih tegas.',
            'rationale' => 'Pembuka lebih kuat.',
        ]);

        Prism::fake([
            (new ResponseBuilder)
                ->addStep(TextStepFake::make()
                    ->withToolCalls([$toolCall])
                    ->withToolResults([new ToolResult(
                        toolCallId: 'call_1',
                        toolName: 'suggest_caption',
                        args: ['content_ref' => $reference, 'caption' => 'Caption baru yang lebih tegas.', 'rationale' => 'Pembuka lebih kuat.'],
                        result: json_encode(['content_ref' => $reference, 'caption' => 'Caption baru yang lebih tegas.', 'rationale' => 'Pembuka lebih kuat.']),
                    )])
                    ->withFinishReason(FinishReason::ToolCalls)
                    ->withUsage(new Usage(10, 10))
                    ->withMeta(new Meta('fake-1', 'fake-model')))
                ->addStep(TextStepFake::make()
                    ->withText('Usulan caption sudah disiapkan.')
                    ->withFinishReason(FinishReason::Stop)
                    ->withUsage(new Usage(10, 10))
                    ->withMeta(new Meta('fake-2', 'fake-model')))
                ->toResponse(),
        ]);

        $response = $this->post('/trace-apu/chat', ['message' => 'Perbaiki caption Pengumuman layanan']);

        $events = array_values(array_filter(explode("\n", trim($response->streamedContent()))));
        $last = json_decode((string) end($events), true);

        $this->assertSame('done', $last['type']);
        $this->assertSame('Caption baru yang lebih tegas.', $last['suggestions'][0]['caption']);

        $service = $this->app->make(TraceApuService::class);
        $history = $service->history($service->scopeFor('global', auth()->user()));
        $this->assertSame($reference, $history[1]['content_ref']);
        $this->assertSame('suggest_caption', $history[1]['tools'][0]['name']);
    }

    public function test_caption_apply_persists_proposal_and_respects_edit_permission(): void
    {
        $this->fakeCorpus();
        $item = ContentItem::factory()->create(['caption' => 'Caption lama']);

        $this->postJson('/trace-apu/caption', [
            'content_ref' => (string) ($item->content_id ?: $item->getKey()),
            'caption' => 'Caption hasil TRACE APU',
        ])
            ->assertOk()
            ->assertJsonPath('content_ref', (string) ($item->content_id ?: $item->getKey()));

        $this->assertSame('Caption hasil TRACE APU', $item->fresh()->caption);

        $this->actingAs(User::factory()->create(['role' => 'viewer', 'primary_role' => 'viewer']));
        session()->put('sparc_v3.active_role', 'viewer');

        $this->postJson('/trace-apu/caption', [
            'content_ref' => (string) ($item->content_id ?: $item->getKey()),
            'caption' => 'Caption editor',
        ])->assertForbidden();

        $this->assertSame('Caption hasil TRACE APU', $item->fresh()->caption);
    }

    public function test_content_performance_filters_by_live_pillar_taxonomy(): void
    {
        ContentItem::factory()->create(['pillar' => 'edukasi', 'reach' => 5000, 'likes' => 200, 'metrics_synced_at' => now()]);

        $tool = collect($this->app->make(TraceApuToolRegistry::class)->tools())
            ->first(fn ($tool): bool => $tool->name() === 'content_performance');

        $this->assertStringContainsString('edukasi', json_encode($tool->parametersAsArray()));
    }

    public function test_draft_returns_structured_script(): void
    {
        $this->fakeCorpus();

        Prism::fake([
            StructuredResponseFake::make()->withStructured([
                'hook' => 'Lima menit cukup?',
                'body' => 'Ikuti tiga langkah ini.',
                'cta' => 'Simpan video ini.',
                'hashtags' => ['layananpublik'],
                'relevance_score' => 84,
            ]),
        ]);

        $this->postJson('/trace-apu/draft', [
            'project' => [
                'id' => 'proj-x',
                'title' => 'Tutorial pendaftaran online',
                'format' => 'reels_shorts',
                'pillar' => 'edukasi',
                'caption' => 'Cukup 3 langkah.',
                'hashtags' => '#LayananPublik',
            ],
            'include_trends' => true,
        ])
            ->assertOk()
            ->assertJsonPath('draft.hook', 'Lima menit cukup?')
            ->assertJsonPath('draft.relevance_score', 84);
    }

    public function test_trends_page_lists_active_insights_with_sources(): void
    {
        TrendInsight::factory()->create([
            'title' => 'Audio viral Reels',
            'sources' => [['title' => 'Contoh', 'url' => 'https://example.com/a']],
        ]);
        TrendInsight::factory()->expired()->create(['title' => 'Kedaluwarsa']);

        $this->get('/trends')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('Trends/Index')
                ->has('trends', 1)
                ->where('trends.0.title', 'Audio viral Reels')
                ->has('trends.0.sources', 1)
                ->where('configured', true)
                ->has('accountTheme.resolved_name'));
    }

    public function test_account_theme_uses_ig_pillars_content_and_brand_profile_without_police_persona(): void
    {
        InstagramConnection::query()->create([
            'account_id' => '12345',
            'username' => 'lazalazhar',
            'name' => 'LAZ Al Azhar',
            'biography' => 'Lembaga Amil Zakat Nasional pemberdayaan dan pendidikan.',
            'connected' => true,
        ]);

        ContentItem::factory()->create([
            'title' => 'Program Beasiswa Pendidikan',
            'pillar' => 'program',
            'format' => 'reels_shorts',
            'caption' => 'Dukung generasi muda lewat #beasiswa dan #filantropi.',
            'metrics_synced_at' => now(),
            'reach' => 2500,
            'likes' => 180,
        ]);

        /** @var AccountThemeService $theme */
        $theme = $this->app->make(AccountThemeService::class);
        $profile = $theme->profile();
        $prompt = $theme->promptBlock();
        $persona = $this->app->make(TraceApuService::class)->instructions('global')['persona'];

        $this->assertStringContainsString('LAZ Al Azhar', $profile['resolved_name']);
        $this->assertContains('beasiswa', $profile['resolved_topics']);
        $this->assertStringNotContainsString('kepolisian', mb_strtolower($prompt));
        $this->assertStringNotContainsString('kepolisian', mb_strtolower($persona));

        AiSetting::storeBrandProfile([
            'account_name' => 'Al Azhar Peduli',
            'niche' => 'Filantropi Islam, zakat, dan pemberdayaan umat',
            'target_audience' => 'Donatur muda dan komunitas peduli',
            'tone_of_voice' => 'Hangat dan inspiratif',
            'focus_topics' => 'zakat, sedekah, beasiswa',
            'avoid_topics' => 'politik praktis',
        ]);

        $updated = $theme->profile();
        $this->assertTrue($updated['has_custom_profile']);
        $this->assertSame('Al Azhar Peduli', $updated['resolved_name']);
        $this->assertSame(['zakat', 'sedekah', 'beasiswa'], $updated['resolved_topics']);
    }

    public function test_openai_gateway_uses_hybrid_rss_grounding_and_filters_unverified_urls(): void
    {
        $this->fakeCorpus();

        AiSetting::store([
            'provider' => AiSetting::PROVIDER_OPENAI,
            'api_key' => 'sk-openai-test',
            'model' => 'cbai/deepseek-v4.1-flash',
        ]);

        $rss = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss">
  <channel>
    <title>Trending</title>
    <item>
      <title>Program Beasiswa Ramadan</title>
      <link>https://trends.google.com/trending/rss?geo=ID</link>
      <ht:approx_traffic>20K+</ht:approx_traffic>
      <ht:news_item>
        <ht:news_item_title>Peluang Beasiswa Sosial Meningkat</ht:news_item_title>
        <ht:news_item_url>https://news.example.org/beasiswa-ramadan</ht:news_item_url>
        <ht:news_item_source>Kompas</ht:news_item_source>
      </ht:news_item>
    </item>
  </channel>
</rss>
XML;

        Http::fake([
            '*' => Http::response($rss, 200, ['Content-Type' => 'application/rss+xml']),
        ]);

        Prism::fake([
            StructuredResponseFake::make()->withStructured([
                'trends' => [
                    [
                        'title' => 'Cerita penerima manfaat beasiswa',
                        'summary' => 'Format cerita personal mengangkat dampak program pendidikan.',
                        'category' => 'topic',
                        'momentum' => 'rising',
                        'relevance_score' => 91,
                        'recommended_pillars' => ['fundraising', 'program', 'pilar_tidak_valid'],
                        'recommended_format' => 'reels_shorts',
                        'hook_ideas' => [
                            ['hook' => 'Dari ruang kelas sederhana, mimpi ini dimulai.', 'rationale' => 'Membuka empati.'],
                        ],
                        'content_ideas' => ['Profil singkat alumni beasiswa'],
                        'source_urls' => [
                            'https://news.example.org/beasiswa-ramadan',
                            'https://fabricated.example.org/not-in-feed',
                            'http://127.0.0.1/local-ssrf',
                        ],
                    ],
                ],
            ]),
        ]);

        $saved = $this->app->make(TrendFinderService::class)->fetchAndStore('fundraising', 'Ramadan');

        $this->assertSame(1, $saved);

        $trend = TrendInsight::sole();
        $this->assertSame(TrendInsight::MODE_HYBRID_RSS, $trend->grounding_mode);
        $this->assertSame('pilar:fundraising · Ramadan', $trend->search_focus);
        $this->assertSame(['fundraising', 'program'], $trend->recommended_pillars);
        $this->assertSame('reels_shorts', $trend->recommended_format);
        $this->assertCount(1, $trend->sources);
        $this->assertSame('https://news.example.org/beasiswa-ramadan', $trend->sources[0]['url']);
    }

    public function test_openai_gateway_falls_back_to_ai_curated_with_empty_sources_when_feeds_fail(): void
    {
        $this->fakeCorpus();

        AiSetting::store([
            'provider' => AiSetting::PROVIDER_OPENAI,
            'api_key' => 'sk-openai-test',
            'model' => 'cbai/deepseek-v4.1-flash',
        ]);

        Http::fake([
            '*' => Http::response('Service Unavailable', 503),
        ]);

        Prism::fake([
            StructuredResponseFake::make()->withStructured([
                'trends' => [
                    [
                        'title' => 'Carousel edukasi transparansi penyaluran',
                        'summary' => 'Audiens menyukai laporan dampak program yang ringkas.',
                        'category' => 'format',
                        'momentum' => 'steady',
                        'relevance_score' => 84,
                        'recommended_pillars' => ['kelembagaan'],
                        'recommended_format' => 'carousel_feed',
                        'hook_ideas' => [
                            ['hook' => 'Ke mana perginya kontribusi Anda bulan ini?', 'rationale' => 'Membangun kepercayaan.'],
                        ],
                        'content_ideas' => ['Infografis ringkas penyaluran program'],
                        'source_urls' => ['https://invented.example.org/should-be-dropped'],
                    ],
                ],
            ]),
        ]);

        $saved = $this->app->make(TrendFinderService::class)->fetchAndStore();

        $this->assertSame(1, $saved);

        $trend = TrendInsight::sole();
        $this->assertSame(TrendInsight::MODE_AI_CURATED, $trend->grounding_mode);
        $this->assertSame([], $trend->sources);
    }

    public function test_synchronous_refresh_trace_apu_trends_and_dismiss_endpoints(): void
    {
        $this->fakeCorpus();

        Prism::fake([
            TextResponseFake::make()->withText('Tren: Reels dampak program. Sumber: https://example.org/story'),
            StructuredResponseFake::make()->withStructured([
                'trends' => [
                    [
                        'title' => 'Reels kisah nyata program sosial',
                        'summary' => 'Video dokumenter singkat 30 detik.',
                        'category' => 'format',
                        'momentum' => 'rising',
                        'relevance_score' => 92,
                        'recommended_pillars' => ['edukasi'],
                        'recommended_format' => 'reels_shorts',
                        'hook_ideas' => [
                            ['hook' => 'Satu langkah kecil hari ini.', 'rationale' => 'Ringkas dan jelas.'],
                        ],
                        'content_ideas' => ['Wawancara penerima manfaat'],
                    ],
                ],
            ]),
        ]);

        $this->postJson('/trends/refresh', ['pillar' => 'edukasi', 'topic' => 'pendidikan'])
            ->assertOk()
            ->assertJsonPath('saved', 1)
            ->assertJsonPath('trends.0.title', 'Reels kisah nyata program sosial')
            ->assertJsonPath('trends.0.recommended_pillars.0', 'edukasi');

        $this->getJson('/trace-apu/trends')
            ->assertOk()
            ->assertJsonCount(1, 'trends')
            ->assertJsonCount(1, 'hooks')
            ->assertJsonPath('trends.0.title', 'Reels kisah nyata program sosial');

        $this->getJson('/trends/data?category=format&pillar=edukasi')
            ->assertOk()
            ->assertJsonCount(1, 'trends');

        $trendId = TrendInsight::sole()->id;

        $this->deleteJson("/trends/{$trendId}")
            ->assertOk()
            ->assertJsonPath('dismissed', true);

        $this->assertNotNull(TrendInsight::find($trendId)?->dismissed_at);
        $this->getJson('/trends/data')->assertOk()->assertJsonCount(0, 'trends');

        $this->actingAs(User::factory()->create(['role' => 'viewer', 'primary_role' => 'viewer']));
        session()->put('sparc_v3.active_role', 'viewer');

        $this->deleteJson("/trends/{$trendId}")->assertForbidden();
    }

    public function test_brand_profile_endpoint_persists_profile_and_enforces_permissions(): void
    {
        $this->putJson('/settings/brand-profile', [
            'account_name' => 'Al Azhar Peduli',
            'niche' => 'Zakat, infak, sedekah, dan pemberdayaan',
            'target_audience' => 'Donatur dan masyarakat peduli',
            'tone_of_voice' => 'Empatik dan informatif',
            'focus_topics' => 'beasiswa, zakat, kemanusiaan',
            'avoid_topics' => 'politik',
        ])
            ->assertOk()
            ->assertJsonPath('accountTheme.resolved_name', 'Al Azhar Peduli')
            ->assertJsonPath('accountTheme.has_custom_profile', true);

        $this->assertSame('Al Azhar Peduli', AiSetting::current()->brand_profile['account_name']);

        $this->actingAs(User::factory()->create(['role' => 'creator', 'primary_role' => 'creator']));
        session()->put('sparc_v3.active_role', 'creator');

        $this->putJson('/settings/brand-profile', [
            'account_name' => 'Unauthorized',
        ])->assertForbidden();
    }

    public function test_studio_project_and_planner_stay_redirect_preserve_trend_context(): void
    {
        $this->post('/studio/projects', [
            'title' => 'Reels Cerita Alumni Beasiswa',
            'format' => 'reels_shorts',
            'pillar' => 'program',
            'pic_name' => 'Tim Konten',
            'hook_text' => 'Tahukah kamu beasiswa ini membuka ratusan peluang?',
            'body_brief' => 'Ceritakan perjalanan penerima manfaat selama 30 detik.',
            'caption' => 'Simpan video ini untuk informasi pendaftaran.',
            'reference_url' => 'https://example.org/beasiswa',
            'source_trend_title' => 'Cerita penerima manfaat beasiswa',
        ])->assertRedirect();

        $projects = session('sparc.studio_projects', []);
        $this->assertCount(1, $projects);
        $this->assertSame('Tahukah kamu beasiswa ini membuka ratusan peluang?', $projects[0]['hookText']);
        $this->assertSame('https://example.org/beasiswa', $projects[0]['referenceUrl']);

        $this->from('/trends')->post('/content', [
            'title' => 'Konten Dari Tren Pendidikan',
            'platform' => 'instagram',
            'format' => 'reels_shorts',
            'pillar' => 'edukasi',
            'pic_name' => 'Tim Konten',
            'priority' => 'normal',
            'production_deadline' => '2026-12-12',
            'publish_date' => '2026-12-14',
            'brief' => 'Ringkasan tren pendidikan.',
            'caption' => 'Hook pembuka.',
            'status' => 'briefing',
            'redirect_to' => 'stay',
        ])->assertRedirect('/trends');

        $this->assertDatabaseHas('content_items', [
            'title' => 'Konten Dari Tren Pendidikan',
            'pillar' => 'edukasi',
        ]);
    }

    public function test_trend_finder_resolves_compact_source_ids_and_recovers_truncated_schema_wrapped_json(): void
    {
        $this->fakeCorpus();

        AiSetting::store([
            'provider' => AiSetting::PROVIDER_OPENAI,
            'api_key' => 'sk-openai-test',
            'model' => 'cbai/deepseek-v4.1-flash',
        ]);

        $rss = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss">
  <channel>
    <title>Trending</title>
    <item>
      <title>Beasiswa PPI 2026</title>
      <link>https://trends.google.com/trending/rss?geo=ID</link>
      <ht:approx_traffic>50K+</ht:approx_traffic>
      <ht:news_item>
        <ht:news_item_title>Beasiswa PPI 2026 untuk Siswa SMA</ht:news_item_title>
        <ht:news_item_url>https://news.example.org/beasiswa-ppi-2026</ht:news_item_url>
        <ht:news_item_source>Detik</ht:news_item_source>
      </ht:news_item>
    </item>
  </channel>
</rss>
XML;

        Http::fake([
            '*' => Http::response($rss, 200, ['Content-Type' => 'application/rss+xml']),
        ]);

        $truncatedPayload = '{"description":"Kurasi tren konten","type":"object","properties":{"trends":['
            .'{"title":"Beasiswa PPI 2026 untuk Siswa SMA","summary":"Panduan syarat beasiswa PPI untuk siswa SMA.","category":"topic","momentum":"rising","relevance_score":95,"recommended_pillars":["edukasi"],"recommended_format":"carousel_feed","hook_ideas":[{"hook":"Syarat asli Beasiswa PPI 2026!","rationale":"Langsung ke inti."}],"content_ideas":["Carousel 5 slide syarat daftar."],"source_ids":["S1","S99"]},'
            .'{"title":"Beasiswa Kuliah Gratis Kampus Swasta","summary":"Informasi';

        $service = new class($this->app->make(AccountThemeService::class), $this->app->make(PublicTrendFeedService::class), $this->app->make(UrlSafetyValidator::class), $truncatedPayload) extends TrendFinderService
        {
            public function __construct(
                AccountThemeService $accountTheme,
                PublicTrendFeedService $publicFeeds,
                UrlSafetyValidator $urlValidator,
                private readonly string $payload,
            ) {
                parent::__construct($accountTheme, $publicFeeds, $urlValidator);
            }

            protected function executeStructuredRequest(StructuredPendingRequest $request): StructuredResponse
            {
                throw new PrismException('Structured object could not be decoded. Received: '.$this->payload);
            }
        };

        $saved = $service->fetchAndStore();

        $this->assertSame(1, $saved);

        $trend = TrendInsight::sole();
        $this->assertSame('Beasiswa PPI 2026 untuk Siswa SMA', $trend->title);
        $this->assertSame(TrendInsight::MODE_HYBRID_RSS, $trend->grounding_mode);
        $this->assertCount(1, $trend->sources);
        $this->assertSame('https://news.example.org/beasiswa-ppi-2026', $trend->sources[0]['url']);
    }

    public function test_gemini_falls_back_to_hybrid_rss_when_google_search_grounding_hits_rate_limit(): void
    {
        $this->fakeCorpus();

        AiSetting::store([
            'provider' => AiSetting::PROVIDER_GEMINI,
            'api_key' => 'google-studio-key',
            'model' => 'gemini-3.5-flash-lite',
        ]);

        $rss = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss">
  <channel>
    <title>Trending</title>
    <item>
      <title>Zakat Pendidikan 2026</title>
      <link>https://trends.google.com/trending/rss?geo=ID</link>
      <ht:approx_traffic>20K+</ht:approx_traffic>
      <ht:news_item>
        <ht:news_item_title>Program Zakat Pendidikan Bantu Pelajar</ht:news_item_title>
        <ht:news_item_url>https://news.example.org/zakat-pendidikan</ht:news_item_url>
        <ht:news_item_source>Republika</ht:news_item_source>
      </ht:news_item>
    </item>
  </channel>
</rss>
XML;

        Http::fake([
            '*' => Http::response($rss, 200, ['Content-Type' => 'application/rss+xml']),
        ]);

        Prism::fake([
            StructuredResponseFake::make()->withStructured([
                'trends' => [
                    [
                        'title' => 'Dampak Zakat Pendidikan bagi Pelajar',
                        'summary' => 'Cerita penerima zakat pendidikan meningkatkan kepercayaan donatur.',
                        'category' => 'topic',
                        'momentum' => 'rising',
                        'relevance_score' => 93,
                        'recommended_pillars' => ['fundraising', 'program'],
                        'recommended_format' => 'reels_shorts',
                        'hook_ideas' => [
                            ['hook' => 'Begini dampak zakatmu untuk pendidikan anak negeri.', 'rationale' => 'Jelas dan menyentuh.'],
                        ],
                        'content_ideas' => ['Reels 30 detik kisah penerima zakat pendidikan.'],
                        'source_ids' => ['S1'],
                    ],
                ],
            ]),
        ]);

        $service = new class($this->app->make(AccountThemeService::class), $this->app->make(PublicTrendFeedService::class), $this->app->make(UrlSafetyValidator::class)) extends TrendFinderService
        {
            protected function executeGeminiSearch(?string $cleanPillar, string $cleanTopic): TextResponse
            {
                throw PrismRateLimitedException::make([]);
            }
        };

        $saved = $service->fetchAndStore();

        $this->assertSame(1, $saved);

        $trend = TrendInsight::sole();
        $this->assertSame(TrendInsight::MODE_HYBRID_RSS, $trend->grounding_mode);
        $this->assertSame('Dampak Zakat Pendidikan bagi Pelajar', $trend->title);
        $this->assertCount(1, $trend->sources);
        $this->assertSame('https://news.example.org/zakat-pendidikan', $trend->sources[0]['url']);
    }

    public function test_scoped_items_skips_embeddings_for_short_greetings_and_bounds_embedding_calls(): void
    {
        ContentItem::factory()->count(20)->create([
            'title' => 'Program Beasiswa Pendidikan LAZ Al Azhar',
            'caption' => 'Update penyaluran beasiswa dan zakat pendidikan.',
        ]);

        $embedCalls = 0;
        $corpus = new class($embedCalls) extends TraceApuCorpusService
        {
            public function __construct(public int &$calls) {}

            public function embed(string $text): ?array
            {
                $this->calls++;

                return [1.0, 0.0];
            }
        };
        $this->app->instance(TraceApuCorpusService::class, $corpus);

        $greetingItems = $corpus->scopedItems('halo', null, 6);
        $this->assertCount(6, $greetingItems);
        $this->assertSame(0, $embedCalls, 'Short greetings must not trigger embedding HTTP calls.');

        $semanticItems = $corpus->scopedItems('program beasiswa pendidikan zakat', null, 6);
        $this->assertCount(6, $semanticItems);
        $this->assertLessThanOrEqual(
            1 + TraceApuCorpusService::MAX_EMBED_CANDIDATES,
            $embedCalls,
            'Semantic lookup must bound per-turn embedding calls to the candidate shortlist.'
        );
    }
}
