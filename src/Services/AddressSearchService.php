<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\Abbreviations;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpMultiClientInterface;
use RuntimeException;

/**
 * Recherche IGN Géoplateforme et Photon en parallèle, puis fusion des résultats.
 * IGN est prioritaire en France ; un résultat à moins de 50 m d'un autre est écarté.
 */
final class AddressSearchService
{
    private const DEFAULT_IGN_URL = 'https://data.geopf.fr/geocodage/search';
    private const DEFAULT_PHOTON_URL = 'https://photon.komoot.io/api/';
    private const DEFAULT_LIMIT = 5;
    private const MERGE_RADIUS_M = 50.0;
    private const DEFAULT_CACHE_TTL = 86400;
    private const DEFAULT_TIMEOUT = 10;

    /** @param array<string, mixed> $config Sections `ign`, `photon` et `search`. */
    public function __construct(
        private readonly HttpMultiClientInterface $http,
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
        $normalized = Abbreviations::normalize($query);
        $cacheKey = 'search:' . $normalized . ':' . $this->zone($depot);
        $cached = $this->cache->get($cacheKey);
        if (is_array($cached)) {
            return ['results' => $cached, 'cached' => true];
        }

        $results = $this->fetch($query, $depot);
        $this->cache->set($cacheKey, $results, (int) ($this->config['search']['cache_ttl'] ?? self::DEFAULT_CACHE_TTL));

        return ['results' => $results, 'cached' => false];
    }

    /** @param array{lat: float, lng: float}|null $depot */
    private function zone(?array $depot): string
    {
        if ($depot === null) {
            return 'none';
        }

        return round($depot['lat'], 2) . ',' . round($depot['lng'], 2);
    }

    /**
     * @param array{lat: float, lng: float}|null $depot
     * @return list<array<string, mixed>>
     */
    private function fetch(string $query, ?array $depot): array
    {
        $limit = max(1, min(5, (int) ($this->config['search']['limit'] ?? self::DEFAULT_LIMIT)));
        $interval = (float) ($this->config['search']['global_min_interval_s'] ?? 0.2);
        $this->throttle->wait('search_ign', $interval);
        $this->throttle->wait('search_photon', $interval);

        $responses = $this->http->getMany([
            'ign' => [
                'url' => $this->ignUrl($query, $depot, $limit),
                'headers' => ['User-Agent: ' . $this->userAgent(), 'Accept-Language: fr'],
                'timeout' => (int) ($this->config['ign']['timeout'] ?? self::DEFAULT_TIMEOUT),
            ],
            'photon' => [
                'url' => $this->photonUrl($query, $depot, $limit),
                'headers' => ['User-Agent: ' . $this->userAgent(), 'Accept-Language: fr'],
                'timeout' => (int) ($this->config['photon']['timeout'] ?? self::DEFAULT_TIMEOUT),
            ],
        ]);

        $ign = self::parse((string) ($responses['ign']['body'] ?? ''), (int) ($responses['ign']['status'] ?? 0), 'ign');
        $photon = self::parse((string) ($responses['photon']['body'] ?? ''), (int) ($responses['photon']['status'] ?? 0), 'photon');

        if ($ign === null && $photon === null) {
            throw new RuntimeException('Les services de recherche sont momentanément indisponibles.');
        }

        return self::merge($ign ?? [], $photon ?? [], $limit);
    }

    private function userAgent(): string
    {
        return (string) ($this->config['search']['user_agent'] ?? 'PrimeLogistics/0.1 (address search)');
    }

    /** @param array{lat: float, lng: float}|null $depot */
    private function ignUrl(string $query, ?array $depot, int $limit): string
    {
        $base = rtrim((string) ($this->config['ign']['base_url'] ?? self::DEFAULT_IGN_URL), '/');
        $parameters = [
            'q' => $query,
            'index' => (string) ($this->config['ign']['index'] ?? 'address,poi'),
            'limit' => (string) $limit,
            'language' => 'fr',
        ];
        if ($depot !== null) {
            $parameters['lat'] = (string) $depot['lat'];
            $parameters['lon'] = (string) $depot['lng'];
        }
        $key = trim((string) ($this->config['ign']['api_key'] ?? ''));
        if ($key !== '') {
            $parameters['api_key'] = $key;
        }

        return $base . '?' . http_build_query($parameters);
    }

    /** @param array{lat: float, lng: float}|null $depot */
    private function photonUrl(string $query, ?array $depot, int $limit): string
    {
        $base = rtrim((string) ($this->config['photon']['base_url'] ?? self::DEFAULT_PHOTON_URL), '/');
        $parameters = ['q' => $query, 'lang' => 'fr', 'limit' => (string) $limit];
        if ($depot !== null) {
            $parameters['lat'] = (string) $depot['lat'];
            $parameters['lon'] = (string) $depot['lng'];
        }

        return $base . '/?' . http_build_query($parameters);
    }

    /** @return list<array<string, mixed>>|null */
    private static function parse(string $body, int $status, string $source): ?array
    {
        if ($status < 200 || $status >= 300) {
            return null;
        }
        $payload = json_decode($body, true);
        if (!is_array($payload) || !isset($payload['features']) || !is_array($payload['features'])) {
            return null;
        }

        $results = [];
        foreach ($payload['features'] as $feature) {
            if (!is_array($feature)) {
                continue;
            }
            $result = $source === 'ign' ? self::formatIgn($feature) : self::formatPhoton($feature);
            if ($result !== null) {
                $results[] = $result;
            }
        }

        return $results;
    }

    /** @param array<string, mixed> $feature */
    private static function formatIgn(array $feature): ?array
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
        $label = trim((string) ($properties['label'] ?? ''));
        if ($label === '') {
            return null;
        }
        $postcode = trim((string) ($properties['postcode'] ?? ''));
        $city = trim((string) ($properties['city'] ?? ''));

        return [
            'label' => $label,
            'secondary' => trim($postcode . ' ' . $city),
            'searchKey' => Abbreviations::normalize($label . ' ' . $postcode . ' ' . $city),
            'lat' => (float) $lat,
            'lng' => (float) $lng,
            'source' => 'ign',
            'type' => (string) ($properties['type'] ?? 'address'),
        ];
    }

    /** @param array<string, mixed> $feature */
    private static function formatPhoton(array $feature): ?array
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
        $number = trim((string) ($properties['housenumber'] ?? ''));
        $street = trim((string) ($properties['street'] ?? ''));
        $name = trim((string) ($properties['name'] ?? ''));
        $label = trim($number . ' ' . $street);
        if ($label === '') {
            $label = $name;
        }
        if ($label === '') {
            return null;
        }
        $postcode = trim((string) ($properties['postcode'] ?? ''));
        $city = trim((string) ($properties['city'] ?? ''));

        return [
            'label' => $label,
            'secondary' => trim($postcode . ' ' . $city),
            'searchKey' => Abbreviations::normalize($label . ' ' . $postcode . ' ' . $city),
            'lat' => (float) $lat,
            'lng' => (float) $lng,
            'source' => 'photon',
            'type' => (string) ($properties['type'] ?? 'address'),
        ];
    }

    /**
     * @param list<array<string, mixed>> $ign
     * @param list<array<string, mixed>> $photon
     * @return list<array<string, mixed>>
     */
    public static function merge(array $ign, array $photon, int $limit = 5): array
    {
        $merged = [];
        foreach ([$ign, $photon] as $group) {
            foreach ($group as $result) {
                if (!is_array($result) || !isset($result['lat'], $result['lng'])) {
                    continue;
                }
                $duplicate = false;
                foreach ($merged as $kept) {
                    if (self::distanceMeters(
                        (float) $kept['lat'],
                        (float) $kept['lng'],
                        (float) $result['lat'],
                        (float) $result['lng']
                    ) < self::MERGE_RADIUS_M) {
                        $duplicate = true;
                        break;
                    }
                }
                if (!$duplicate) {
                    $merged[] = $result;
                }
                if (count($merged) >= $limit) {
                    return $merged;
                }
            }
        }

        return $merged;
    }

    public static function distanceMeters(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $radius = 6_371_000.0;
        $phi1 = deg2rad($lat1);
        $phi2 = deg2rad($lat2);
        $deltaPhi = $phi2 - $phi1;
        $deltaLambda = deg2rad($lng2 - $lng1);
        $a = sin($deltaPhi / 2) ** 2 + cos($phi1) * cos($phi2) * sin($deltaLambda / 2) ** 2;

        return 2 * $radius * asin(min(1.0, sqrt($a)));
    }
}
