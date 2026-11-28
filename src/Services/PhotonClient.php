<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use RuntimeException;

/** Autocomplétion d'adresses via Photon, avec cache court et débit maîtrisé. */
final class PhotonClient
{
    private const DEFAULT_BASE_URL = 'https://photon.komoot.io';
    private const DEFAULT_LANGUAGE = 'fr';
    private const DEFAULT_LIMIT = 5;
    private const DEFAULT_CACHE_TTL = 86400;
    private const DEFAULT_MIN_INTERVAL = 0.2;
    private const DEFAULT_TIMEOUT = 10;

    /** @param array<string, mixed> $config Section `photon` de la configuration. */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly FileCache $cache,
        private readonly GlobalThrottle $throttle,
        private readonly array $config
    ) {
    }

    /**
     * @param array{lat: float, lng: float}|null $depot
     * @return array{results: list<array<string, mixed>>, cached: bool}
     */
    public function search(string $query, ?array $depot): array
    {
        $query = self::normalize($query);
        $cacheKey = $this->cacheKey($query, $depot);
        $cached = $this->cache->get($cacheKey);
        if (is_array($cached)) {
            return ['results' => $cached, 'cached' => true];
        }

        $results = $this->request($query, $depot);
        $this->cache->set($cacheKey, $results, (int) ($this->config['cache_ttl'] ?? self::DEFAULT_CACHE_TTL));

        return ['results' => $results, 'cached' => false];
    }

    /** @return list<array<string, mixed>> */
    private function request(string $query, ?array $depot): array
    {
        $this->throttle->wait('photon', (float) ($this->config['global_min_interval_s'] ?? self::DEFAULT_MIN_INTERVAL));

        $response = $this->http->get(
            $this->buildUrl($query, $depot),
            [
                'User-Agent: ' . (string) ($this->config['user_agent'] ?? 'PrimeLogistics/0.1'),
                'Accept-Language: ' . $this->language(),
            ],
            (int) ($this->config['timeout'] ?? self::DEFAULT_TIMEOUT)
        );

        if ($response['status'] !== 200) {
            throw new RuntimeException('Le service de suggestion est momentanément indisponible.');
        }

        $payload = json_decode($response['body'], true);
        if (!is_array($payload) || !isset($payload['features']) || !is_array($payload['features'])) {
            throw new RuntimeException('Le service de suggestion a renvoyé une réponse inattendue.');
        }

        $results = [];
        foreach ($payload['features'] as $feature) {
            if (!is_array($feature)) {
                continue;
            }
            $result = self::formatFeature($feature);
            if ($result !== null) {
                $results[] = $result;
            }
            if (count($results) >= $this->limit()) {
                break;
            }
        }

        return $results;
    }

    /** @param array<string, mixed> $feature */
    private static function formatFeature(array $feature): ?array
    {
        $coordinates = $feature['geometry']['coordinates'] ?? null;
        if (!is_array($coordinates) || !isset($coordinates[0], $coordinates[1])) {
            return null;
        }

        $lng = filter_var($coordinates[0], FILTER_VALIDATE_FLOAT);
        $lat = filter_var($coordinates[1], FILTER_VALIDATE_FLOAT);
        if ($lng === false || $lat === false) {
            return null;
        }

        $properties = is_array($feature['properties'] ?? null) ? $feature['properties'] : [];
        $label = self::shortLabel($properties);
        if ($label === '') {
            return null;
        }

        $secondary = self::secondaryLabel($properties);
        return [
            'label' => $label,
            'secondary' => $secondary,
            'full_label' => trim($label . ($secondary === '' ? '' : ', ' . $secondary)),
            'lat' => (float) $lat,
            'lng' => (float) $lng,
            'type' => (string) ($properties['type'] ?? ''),
            'place_id' => (string) ($properties['osm_id'] ?? ''),
        ];
    }

    /** @param array<string, mixed> $properties */
    private static function shortLabel(array $properties): string
    {
        $number = trim((string) ($properties['housenumber'] ?? ''));
        $street = trim((string) ($properties['street'] ?? ''));
        if ($street !== '') {
            return trim($number . ' ' . $street);
        }

        return trim((string) ($properties['name'] ?? ''));
    }

    /** @param array<string, mixed> $properties */
    private static function secondaryLabel(array $properties): string
    {
        $postcode = trim((string) ($properties['postcode'] ?? ''));
        $city = trim((string) ($properties['city'] ?? ''));
        if ($city === '') {
            $city = trim((string) ($properties['town'] ?? ''));
        }
        if ($city === '') {
            $city = trim((string) ($properties['village'] ?? ''));
        }

        return trim($postcode . ($postcode === '' || $city === '' ? '' : ' ') . $city);
    }

    /** @param array{lat: float, lng: float}|null $depot */
    private function buildUrl(string $query, ?array $depot): string
    {
        $base = rtrim((string) ($this->config['base_url'] ?? self::DEFAULT_BASE_URL), '/');
        if ($base === '') {
            throw new RuntimeException('Le service de suggestion est momentanément indisponible.');
        }

        $parameters = [
            'q' => $query,
            'limit' => (string) $this->limit(),
            'lang' => $this->language(),
        ];
        if ($depot !== null) {
            $parameters['lat'] = (string) round($depot['lat'], 6);
            $parameters['lon'] = (string) round($depot['lng'], 6);
        }

        return $base . '/api/?' . http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
    }

    /** @param array{lat: float, lng: float}|null $depot */
    private function cacheKey(string $query, ?array $depot): string
    {
        $zone = $depot === null
            ? 'none'
            : round($depot['lat'], 3) . ':' . round($depot['lng'], 3);
        $base = rtrim((string) ($this->config['base_url'] ?? self::DEFAULT_BASE_URL), '/');
        return 'autocomplete-v1|' . $base . '|' . $this->language() . '|' . $this->limit() . '|' . $zone . '|' . $query;
    }

    private function language(): string
    {
        $language = trim((string) ($this->config['language'] ?? self::DEFAULT_LANGUAGE));
        return $language === '' ? self::DEFAULT_LANGUAGE : $language;
    }

    private function limit(): int
    {
        $limit = filter_var($this->config['limit'] ?? self::DEFAULT_LIMIT, FILTER_VALIDATE_INT);
        if ($limit === false || $limit < 1) {
            return self::DEFAULT_LIMIT;
        }

        return min(5, $limit);
    }

    private static function normalize(string $query): string
    {
        $query = preg_replace('/\s+/u', ' ', trim($query)) ?? trim($query);
        return $query;
    }
}
