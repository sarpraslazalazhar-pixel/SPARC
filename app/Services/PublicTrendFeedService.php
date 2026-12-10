<?php

namespace App\Services;

use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use SimpleXMLElement;
use Throwable;

/**
 * Fetches live public Indonesian trends and topic news feeds for hybrid grounding
 * when the configured AI provider does not expose native Google Search grounding.
 */
class PublicTrendFeedService
{
    public const GOOGLE_TRENDS_RSS_URL = 'https://trends.google.com/trending/rss?geo=ID';

    public const MAX_ITEMS = 24;

    public function __construct(
        private readonly UrlSafetyValidator $urlValidator,
    ) {}

    /**
     * Fetch grounded trend/news items across Google Trends ID and Google News RSS.
     *
     * @param  list<string>  $keywords
     * @return array{
     *     items: list<array{title: string, source: string, url: string, published_at: string, snippet: string}>,
     *     sources: list<array{title: string, url: string}>
     * }
     */
    public function fetch(array $keywords): array
    {
        $urls = [self::GOOGLE_TRENDS_RSS_URL];

        foreach (array_slice($keywords, 0, 3) as $keyword) {
            $clean = trim($keyword);
            if ($clean === '') {
                continue;
            }
            $urls[] = 'https://news.google.com/rss/search?q='.rawurlencode($clean).'&hl=id&gl=ID&ceid=ID:id';
        }

        $safeFeedUrls = [];
        $validatedHosts = [];
        foreach ($urls as $feedUrl) {
            try {
                $host = strtolower((string) parse_url($feedUrl, PHP_URL_HOST));
                if ($host === '') {
                    continue;
                }
                if (! isset($validatedHosts[$host])) {
                    $this->urlValidator->assertSafeOrFail($feedUrl);
                    $validatedHosts[$host] = true;
                }
                $safeFeedUrls[] = $feedUrl;
            } catch (Throwable) {
                continue;
            }
        }

        $responses = $this->fetchFeedsInParallel($safeFeedUrls);

        $items = [];
        $seenUrls = [];

        foreach ($responses as $xmlBody) {
            $parsed = $this->parseRssXml($xmlBody);
            foreach ($parsed as $item) {
                $url = $item['url'];
                if ($url === '' || isset($seenUrls[$url])) {
                    continue;
                }
                $seenUrls[$url] = true;
                $items[] = $item;

                if (count($items) >= self::MAX_ITEMS) {
                    break 2;
                }
            }
        }

        $sources = array_values(array_map(static fn (array $item): array => [
            'title' => $item['source'] !== '' ? $item['source'].': '.Str::limit($item['title'], 55) : Str::limit($item['title'], 70),
            'url' => $item['url'],
        ], $items));

        return [
            'items' => $items,
            'sources' => $sources,
        ];
    }

    /**
     * Format fetched items into a grounded text brief for Stage-2 structured normalization.
     *
     * @param  list<array{title: string, source: string, url: string, published_at: string, snippet: string}>  $items
     */
    public function formatReport(array $items): string
    {
        if ($items === []) {
            return '';
        }

        $lines = ['Daftar sinyal tren & berita publik Indonesia terkini (pakai kode sumber seperti S1, S2 pada source_ids untuk merujuk item di bawah):'];
        foreach ($items as $index => $item) {
            $code = 'S'.($index + 1);
            $parts = [
                '['.$code.'] '.$item['title'],
                $item['source'] !== '' ? 'Sumber: '.$item['source'] : null,
                $item['published_at'] !== '' ? 'Tanggal: '.$item['published_at'] : null,
                $item['snippet'] !== '' ? 'Ringkasan: '.$item['snippet'] : null,
            ];
            $lines[] = implode(' | ', array_filter($parts));
        }

        return implode("\n", $lines);
    }

    /**
     * Fetch all RSS feeds concurrently so slow feeds never stack timeouts sequentially.
     *
     * @param  list<string>  $feedUrls
     * @return list<string>
     */
    private function fetchFeedsInParallel(array $feedUrls): array
    {
        if ($feedUrls === []) {
            return [];
        }

        try {
            $responses = Http::pool(static function (Pool $pool) use ($feedUrls): array {
                return array_map(
                    static fn (string $url) => $pool
                        ->timeout(4)
                        ->connectTimeout(3)
                        ->withHeaders([
                            'Accept' => 'application/rss+xml, application/xml, text/xml;q=0.9',
                            'User-Agent' => 'SPARC-TrendFinder/1.0',
                        ])
                        ->get($url),
                    $feedUrls
                );
            });
        } catch (Throwable) {
            return [];
        }

        $bodies = [];
        foreach ($responses as $response) {
            if ($response instanceof Response && $response->successful()) {
                $bodies[] = $response->body();
            }
        }

        return $bodies;
    }

    /**
     * Parse RSS 2.0 XML securely (network entity loading disabled).
     *
     * @return list<array{title: string, source: string, url: string, published_at: string, snippet: string}>
     */
    private function parseRssXml(string $xml): array
    {
        if (trim($xml) === '') {
            return [];
        }

        $previousState = libxml_use_internal_errors(true);

        try {
            $parsed = simplexml_load_string($xml, SimpleXMLElement::class, LIBXML_NOCDATA | LIBXML_NONET);
            if (! $parsed instanceof SimpleXMLElement || ! isset($parsed->channel->item)) {
                return [];
            }

            $results = [];
            $count = 0;

            foreach ($parsed->channel->item as $item) {
                if ($count >= 8) {
                    break;
                }

                $title = $this->cleanText((string) ($item->title ?? ''));
                $link = trim((string) ($item->link ?? ''));
                $pubDate = trim((string) ($item->pubDate ?? ''));
                $sourceName = $this->cleanText((string) ($item->source ?? ''));
                $snippet = $this->cleanText((string) ($item->description ?? ''));

                // Google Trends RSS embeds the actual publisher headline + URL inside <ht:news_item>.
                $namespaces = $item->getNamespaces(true);
                if (isset($namespaces['ht'])) {
                    $ht = $item->children($namespaces['ht']);
                    if (isset($ht->news_item)) {
                        $firstNews = $ht->news_item[0];
                        $newsTitle = $this->cleanText((string) ($firstNews->news_item_title ?? ''));
                        $newsUrl = trim((string) ($firstNews->news_item_url ?? ''));
                        $newsSource = $this->cleanText((string) ($firstNews->news_item_source ?? ''));
                        $traffic = trim((string) ($ht->approx_traffic ?? ''));

                        if ($newsUrl !== '' && $this->isSafeUrl($newsUrl)) {
                            $link = $newsUrl;
                        }
                        if ($newsSource !== '') {
                            $sourceName = $newsSource;
                        }
                        if ($newsTitle !== '' && $title !== '') {
                            $snippet = $newsTitle.($traffic !== '' ? " (volume pencarian {$traffic})" : '');
                        }
                    }
                }

                if ($title === '' || $link === '' || ! $this->isSafeUrl($link)) {
                    continue;
                }

                $results[] = [
                    'title' => Str::limit($title, 180),
                    'source' => $sourceName !== '' ? Str::limit($sourceName, 60) : $this->hostLabel($link),
                    'url' => $link,
                    'published_at' => $pubDate,
                    'snippet' => Str::limit($snippet, 220),
                ];
                $count++;
            }

            return $results;
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($previousState);
        }
    }

    /**
     * Fast structural URL check for external display links (avoids 30+ blocking DNS lookups per refresh).
     */
    private function isSafeUrl(string $url): bool
    {
        if (! $this->urlValidator->isSafeHttpUrl($url)) {
            return false;
        }

        $host = strtolower(trim((string) parse_url($url, PHP_URL_HOST), '[]'));
        if ($host === '' || $host === 'localhost' || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
            return false;
        }

        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
        }

        return true;
    }

    private function cleanText(string $text): string
    {
        $decoded = html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8');

        return trim((string) preg_replace('/\s+/u', ' ', $decoded));
    }

    private function hostLabel(string $url): string
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));

        return preg_replace('/^www\./', '', $host) ?: 'Web';
    }
}
