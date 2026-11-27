<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use RuntimeException;

/** Recherche d'adresses via Nominatim, avec cache et respect strict de la politique d'usage. */
final class NominatimClient
{
    private const DEFAULT_COUNTRIES = 'fr,it';
    private const DEFAULT_LANGUAGE = 'fr';
    private const DEFAULT_LIMIT = 3;
    private const DEFAULT_RADIUS_KM = 50.0;

    private readonly ArrondissementNormalizer $normalizer;
    private readonly AddressQuerySimplifier $simplifier;

    /** @param array<string, mixed> $config Section `nominatim` de la configuration. */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly FileCache $cache,
        private readonly GlobalThrottle $throttle,
        private readonly array $config,
        ?ArrondissementNormalizer $normalizer = null,
        ?AddressQuerySimplifier $simplifier = null
    ) {
        $this->normalizer = $normalizer ?? new ArrondissementNormalizer();
        $this->simplifier = $simplifier ?? new AddressQuerySimplifier();
    }

    /**
     * @param array{lat: float, lng: float}|null $depot
     * @return array{results: list<array<string, mixed>>, cached: bool}
     */
    public function search(string $query, ?array $depot): array
    {
        $query = trim($this->normalizer->normalize(trim($query)));
        $cacheKey = $this->cacheKey($query, $depot);
        $cached = $this->cache->get($cacheKey);
        if (is_array($cached)) {
            return ['results' => $cached, 'cached' => true];
        }

        $results = $this->request($query, $depot);
        $simplified = $this->simplifier->simplify($query);
        if ($results === [] && $simplified !== $query) {
            // Un seul essai supplémentaire, lui aussi espacé par le verrou global.
            $results = $this->request($simplified, $depot);
        }

        $this->cache->set($cacheKey, $results, (int) ($this->config['cache_ttl'] ?? 2592000));

        return ['results' => $results, 'cached' => false];
    }

    /**
     * Géocodage inverse d'une position, avec le même cache et le même verrou global que la recherche.
     *
     * @return array{label: string, lat: float, lng: float, type: string, place_id: string}|null
     */
    public function reverse(float $lat, float $lng): ?array
    {
        $cacheKey = $this->reverseCacheKey($lat, $lng);
        $cached = $this->cache->get($cacheKey);
        if (is_array($cached)) {
            return $cached === [] ? null : $cached;
        }

        $place = $this->reverseRequest($lat, $lng);
        // Un résultat négatif est aussi mis en cache pour éviter d'interroger Nominatim en boucle.
        $this->cache->set($cacheKey, $place ?? [], (int) ($this->config['cache_ttl'] ?? 2592000));

        return $place;
    }

    /** @return array{label: string, lat: float, lng: float, type: string, place_id: string}|null */
    private function reverseRequest(float $lat, float $lng): ?array
    {
        $this->throttle->wait('nominatim', (float) ($this->config['global_min_interval_s'] ?? 1.0));

        $response = $this->http->get(
            $this->buildReverseUrl($lat, $lng),
            [
                'User-Agent: ' . (string) ($this->config['user_agent'] ?? 'PrimeLogistics/0.1'),
                'Accept-Language: ' . $this->language(),
            ],
            (int) ($this->config['timeout'] ?? 10)
        );

        if ($response['status'] !== 200) {
            throw new RuntimeException('Le service de géocodage est momentanément indisponible.');
        }

        $item = json_decode($response['body'], true);
        if (!is_array($item)) {
            throw new RuntimeException('Le service de géocodage a renvoyé une réponse inattendue.');
        }
        if (!isset($item['lat'], $item['lon'])) {
            return null;
        }

        $resultLat = filter_var($item['lat'], FILTER_VALIDATE_FLOAT);
        $resultLng = filter_var($item['lon'], FILTER_VALIDATE_FLOAT);
        if ($resultLat === false || $resultLng === false) {
            return null;
        }

        return [
            'label' => self::formatLabel($item),
            'lat' => (float) $resultLat,
            'lng' => (float) $resultLng,
            'type' => (string) ($item['type'] ?? ''),
            'place_id' => (string) ($item['place_id'] ?? ''),
        ];
    }

    /** Construit l'URL de géocodage inverse imposée par la politique Nominatim. */
    private function buildReverseUrl(float $lat, float $lng): string
    {
        $base = rtrim((string) ($this->config['base_url'] ?? ''), '/');
        if ($base === '') {
            throw new RuntimeException('Le service de géocodage est momentanément indisponible.');
        }

        $parameters = [
            'format' => 'jsonv2',
            'lat' => (string) round($lat, 6),
            'lon' => (string) round($lng, 6),
            'zoom' => '18',
            'addressdetails' => '1',
            'accept-language' => $this->language(),
        ];

        return $base . '/reverse?' . http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
    }

    /** @return list<array<string, mixed>> */
    private function request(string $query, ?array $depot): array
    {
        $this->throttle->wait('nominatim', (float) ($this->config['global_min_interval_s'] ?? 1.0));

        $response = $this->http->get(
            $this->buildUrl($query, $depot),
            [
                'User-Agent: ' . (string) ($this->config['user_agent'] ?? 'PrimeLogistics/0.1'),
                'Accept-Language: ' . $this->language(),
            ],
            (int) ($this->config['timeout'] ?? 10)
        );

        if ($response['status'] !== 200) {
            throw new RuntimeException('Le service de géocodage est momentanément indisponible.');
        }

        $items = json_decode($response['body'], true);
        if (!is_array($items)) {
            throw new RuntimeException('Le service de géocodage a renvoyé une réponse inattendue.');
        }

        $results = [];
        foreach ($items as $item) {
            if (!is_array($item) || !isset($item['lat'], $item['lon'])) {
                continue;
            }
            $lat = filter_var($item['lat'], FILTER_VALIDATE_FLOAT);
            $lng = filter_var($item['lon'], FILTER_VALIDATE_FLOAT);
            if ($lat === false || $lng === false) {
                continue;
            }

            $results[] = [
                'label' => self::formatLabel($item),
                'lat' => (float) $lat,
                'lng' => (float) $lng,
                'type' => (string) ($item['type'] ?? ''),
                'place_id' => (string) ($item['place_id'] ?? ''),
            ];
        }

        return $results;
    }

    /** Construit l'URL avec les paramètres imposés par la politique Nominatim. */
    private function buildUrl(string $query, ?array $depot): string
    {
        $base = rtrim((string) ($this->config['base_url'] ?? ''), '/');
        if ($base === '') {
            throw new RuntimeException('Le service de géocodage est momentanément indisponible.');
        }

        $parameters = [
            'q' => $query,
            'format' => 'jsonv2',
            'addressdetails' => '1',
            'limit' => (string) $this->limit(),
            'countrycodes' => $this->countries(),
            'accept-language' => $this->language(),
            'bounded' => '0',
        ];

        if ($depot !== null) {
            $parameters['viewbox'] = implode(',', array_map(
                static fn (float $value): string => (string) round($value, 4),
                self::viewbox($depot['lat'], $depot['lng'])
            ));
        }

        return $base . '/search?' . http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
    }

    /** Libellé lisible : numéro + rue, code postal + ville. */
    public static function formatLabel(array $item): string
    {
        $address = is_array($item['address'] ?? null) ? $item['address'] : [];
        $number = trim((string) ($address['house_number'] ?? ''));
        $road = trim((string) ($address['road'] ?? ''));
        $street = trim($number . ' ' . $road);

        if ($street === '') {
            $street = trim((string) ($item['name'] ?? ''));
        }
        if ($street === '') {
            $parts = explode(',', (string) ($item['display_name'] ?? ''));
            $street = trim($parts[0] ?? '');
        }

        $city = '';
        foreach (['city', 'town', 'village', 'municipality'] as $key) {
            if (trim((string) ($address[$key] ?? '')) !== '') {
                $city = trim((string) $address[$key]);
                break;
            }
        }

        $postcode = trim((string) ($address['postcode'] ?? ''));
        $locality = trim($postcode . ' ' . $city);

        return $locality !== '' ? trim($street . ', ' . $locality, ', ') : $street;
    }

    /** Viewbox d'environ 50 km autour du dépôt, transmise avec bounded=0. */
    public static function viewbox(float $lat, float $lng, float $radiusKm = self::DEFAULT_RADIUS_KM): array
    {
        $radiusKm = max(1.0, $radiusKm);
        $latDelta = $radiusKm / 111.0;
        $longitudeDegreesPerKm = 111.0 * max(0.2, cos(deg2rad($lat)));
        $lngDelta = min(1.5, $radiusKm / $longitudeDegreesPerKm);

        $clamp = static fn (float $value, float $min, float $max): float => max($min, min($max, $value));

        return [
            $clamp($lng - $lngDelta, -180.0, 180.0),
            $clamp($lat + $latDelta, -90.0, 90.0),
            $clamp($lng + $lngDelta, -180.0, 180.0),
            $clamp($lat - $latDelta, -90.0, 90.0),
        ];
    }

    private function countries(): string
    {
        $value = strtolower(trim((string) ($this->config['countrycodes'] ?? self::DEFAULT_COUNTRIES)));
        return preg_match('/^[a-z]{2}(,[a-z]{2})*$/', $value) === 1 ? $value : self::DEFAULT_COUNTRIES;
    }

    private function language(): string
    {
        $value = strtolower(trim((string) ($this->config['language'] ?? self::DEFAULT_LANGUAGE)));
        return preg_match('/^[a-z]{2}(-[a-z]{2})?$/', $value) === 1 ? $value : self::DEFAULT_LANGUAGE;
    }

    private function limit(): int
    {
        $limit = (int) ($this->config['limit'] ?? self::DEFAULT_LIMIT);
        return $limit >= 1 && $limit <= 5 ? $limit : self::DEFAULT_LIMIT;
    }

    /** La clé inclut le biais géographique : un même texte peut donner des résultats différents. */
    private function cacheKey(string $query, ?array $depot): string
    {
        $normalized = mb_strtolower($query, 'UTF-8');
        $bias = $depot === null
            ? 'none'
            : round($depot['lat'], 2) . ':' . round($depot['lng'], 2);

        return implode('|', [
            'geocode-v2',
            $normalized,
            $this->countries(),
            $this->language(),
            (string) $this->limit(),
            $bias,
        ]);
    }

    /** Précision volontairement limitée : deux positions très proches partagent le même libellé. */
    private function reverseCacheKey(float $lat, float $lng): string
    {
        return implode('|', [
            'geocode-reverse-v1',
            (string) round($lat, 5),
            (string) round($lng, 5),
            $this->language(),
        ]);
    }
}
