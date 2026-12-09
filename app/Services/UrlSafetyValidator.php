<?php

namespace App\Services;

use RuntimeException;

class UrlSafetyValidator
{
    /**
     * Validate that an external URL uses http(s) and does not target private, loopback, or metadata hosts.
     *
     * @return array{safe: bool, reason: ?string}
     */
    public function validateExternalUrl(?string $url, bool $allowPrivateOverride = false): array
    {
        $trimmed = trim((string) $url);
        if ($trimmed === '' || ! filter_var($trimmed, FILTER_VALIDATE_URL)) {
            return [
                'safe' => false,
                'reason' => 'Format URL tidak valid.',
            ];
        }

        $parts = parse_url($trimmed);
        if (! is_array($parts)) {
            return [
                'safe' => false,
                'reason' => 'URL tidak dapat diparsing dengan aman.',
            ];
        }

        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        if (! in_array($scheme, ['http', 'https'], true)) {
            return [
                'safe' => false,
                'reason' => 'URL hanya diperbolehkan menggunakan protokol http:// atau https://.',
            ];
        }

        if (isset($parts['user']) || isset($parts['pass'])) {
            return [
                'safe' => false,
                'reason' => 'URL tidak boleh menyertakan kredensial userinfo (user:pass@).',
            ];
        }

        $host = strtolower(trim((string) ($parts['host'] ?? ''), '[]'));
        if ($host === '') {
            return [
                'safe' => false,
                'reason' => 'Host URL tidak valid.',
            ];
        }

        $allowPrivate = $allowPrivateOverride || (bool) config('services.allow_private_urls', false);
        if ($allowPrivate) {
            return ['safe' => true, 'reason' => null];
        }

        if ($this->isBlockedHostname($host)) {
            return [
                'safe' => false,
                'reason' => 'Host internal, loopback, atau metadata cloud tidak diperbolehkan.',
            ];
        }

        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            if (! $this->isPublicIp($host)) {
                return [
                    'safe' => false,
                    'reason' => 'Alamat IP privat, loopback, atau reserved tidak diperbolehkan.',
                ];
            }

            return ['safe' => true, 'reason' => null];
        }

        foreach ($this->resolveHostIps($host) as $resolvedIp) {
            if (! $this->isPublicIp($resolvedIp)) {
                return [
                    'safe' => false,
                    'reason' => 'Host mengarah ke alamat IP internal atau metadata yang diblokir.',
                ];
            }
        }

        return ['safe' => true, 'reason' => null];
    }

    /**
     * Assert external URL safety right before dispatching outbound HTTP calls (mitigates DNS rebinding).
     */
    public function assertSafeOrFail(?string $url, bool $allowPrivateOverride = false): void
    {
        $result = $this->validateExternalUrl($url, $allowPrivateOverride);
        if (! $result['safe']) {
            throw new RuntimeException($result['reason'] ?? 'URL tujuan diblokir oleh kebijakan keamanan.');
        }
    }

    /**
     * Check whether a user-supplied link/asset URL uses a safe http(s) scheme (or safe local `/storage/` path).
     */
    public function isSafeHttpUrl(?string $url, bool $allowRelativeStorage = false): bool
    {
        $trimmed = trim((string) $url);
        if ($trimmed === '') {
            return true;
        }

        if ($allowRelativeStorage && str_starts_with($trimmed, '/storage/') && ! str_contains($trimmed, '..')) {
            return true;
        }

        if (! filter_var($trimmed, FILTER_VALIDATE_URL)) {
            return false;
        }

        $scheme = strtolower((string) parse_url($trimmed, PHP_URL_SCHEME));

        return in_array($scheme, ['http', 'https'], true);
    }

    protected function isBlockedHostname(string $host): bool
    {
        $exactBlocked = [
            'localhost',
            'localhost.localdomain',
            'ip6-localhost',
            'ip6-loopback',
            'metadata.google.internal',
            'metadata.goog',
            'metadata',
        ];

        if (in_array($host, $exactBlocked, true)) {
            return true;
        }

        foreach (['.localhost', '.local', '.internal', '.localdomain', '.home.arpa'] as $suffix) {
            if (str_ends_with($host, $suffix)) {
                return true;
            }
        }

        return false;
    }

    protected function isPublicIp(string $ip): bool
    {
        $normalized = $ip;
        if (str_starts_with(strtolower($ip), '::ffff:')) {
            $candidateV4 = substr($ip, 7);
            if (filter_var($candidateV4, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
                $normalized = $candidateV4;
            }
        }

        if (filter_var($normalized, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            return false;
        }

        // Also block Carrier-Grade NAT (100.64.0.0/10) which FILTER_FLAG_NO_PRIV_RANGE omits.
        if (filter_var($normalized, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            $long = ip2long($normalized);
            if ($long !== false) {
                $cgnatStart = ip2long('100.64.0.0');
                $cgnatEnd = ip2long('100.127.255.255');
                if ($long >= $cgnatStart && $long <= $cgnatEnd) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * @return list<string>
     */
    protected function resolveHostIps(string $host): array
    {
        $ips = [];

        if (function_exists('dns_get_record')) {
            $records = @dns_get_record($host, DNS_A | DNS_AAAA);
            if (is_array($records)) {
                foreach ($records as $record) {
                    if (! empty($record['ip']) && is_string($record['ip'])) {
                        $ips[] = $record['ip'];
                    }
                    if (! empty($record['ipv6']) && is_string($record['ipv6'])) {
                        $ips[] = $record['ipv6'];
                    }
                }
            }
        }

        if ($ips === [] && function_exists('gethostbynamel')) {
            $resolved = @gethostbynamel($host);
            if (is_array($resolved)) {
                $ips = array_values(array_filter($resolved, 'is_string'));
            }
        }

        return array_values(array_unique($ips));
    }
}
