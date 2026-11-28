<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\Abbreviations;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpMultiClientInterface;
use PrimeLogistics\Support\Landmarks;
use RuntimeException;

/**
 * Recherche IGN Géoplateforme et Photon en parallèle sur la requête d'origine
 * et sa forme développée (2 variantes maximum), puis classement par pertinence.
 * Un résultat à moins de 50 m d'un autre est écarté.
 */
final class AddressSearchService
{
    private const DEFAULT_IGN_URL = 'https://data.geopf.fr/geocodage/search';
    private const DEFAULT_PHOTON_URL = 'https://photon.komoot.io/api/';
    private const DEFAULT_LIMIT = 5;
    private const MERGE_RADIUS_M = 50.0;
    private const DEFAULT_CACHE_TTL = 86400;
    private const DEFAULT_TIMEOUT = 10;

    /** Villes italiennes : la variante italienne est prioritaire à score égal. */
    private const ITALIAN_CITIES = [
        'parme' => 'parma',
        'milan' => 'milano',
        'turin' => 'torino',
        'florence' => 'firenze',
        'naples' => 'napoli',
        'genes' => 'genova',
        'rome' => 'roma',
        'venise' => 'venezia',
        'bologne' => 'bologna',
        'reggio d emilie' => 'reggio emilia',
        'plaisance' => 'piacenza',
        'modene' => 'modena',
    ];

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
        $cacheKey = 'search:v3:' . $normalized . ':' . $this->zone($depot);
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
        $providerLimit = max($limit * 5, 20);
        $variants = self::variants($query);
        $interval = (float) ($this->config['search']['global_min_interval_s'] ?? 0.2);
        foreach (array_keys($variants) as $variantKey) {
            $this->throttle->wait('search_ign_' . $variantKey, $interval);
            $this->throttle->wait('search_photon_' . $variantKey, $interval);
        }

        /** @var array<string, array<string, list<array<string, mixed>>|null>> $byVariant */
        $byVariant = [];
        foreach ($variants as $variantKey => $variant) {
            $responses = $this->http->getMany([
                'ign' => [
                    'url' => $this->ignUrl($variant, $depot, $providerLimit),
                    'headers' => ['User-Agent: ' . $this->userAgent(), 'Accept-Language: fr'],
                    'timeout' => (int) ($this->config['ign']['timeout'] ?? self::DEFAULT_TIMEOUT),
                ],
                'photon' => [
                    'url' => self::photonUrl($variant, $depot, $providerLimit, $this->config),
                    'headers' => ['User-Agent: ' . $this->userAgent(), 'Accept-Language: fr'],
                    'timeout' => (int) ($this->config['photon']['timeout'] ?? self::DEFAULT_TIMEOUT),
                ],
            ]);

            $byVariant[$variantKey] = [
                'ign' => self::parse((string) ($responses['ign']['body'] ?? ''), (int) ($responses['ign']['status'] ?? 0), 'ign'),
                'photon' => self::parse((string) ($responses['photon']['body'] ?? ''), (int) ($responses['photon']['status'] ?? 0), 'photon'),
            ];
        }

        $usable = false;
        foreach ($byVariant as $providers) {
            if ($providers['ign'] !== null || $providers['photon'] !== null) {
                $usable = true;
                break;
            }
        }
        if (!$usable) {
            throw new RuntimeException('Les services de recherche sont momentanément indisponibles.');
        }

        // Nominatim est volontairement absent de la frappe : il n'est appelé que
        // par ExplicitAddressResolver, après validation explicite et échec Photon.
        return self::rank($byVariant, $variants, $query, $depot, $limit);
    }

    /**
     * Deux variantes maximum : la saisie d'origine et sa forme développée si elle diffère.
     * @return array<string, string>
     */
    public static function variants(string $query): array
    {
        $original = trim($query);
        $expanded = Abbreviations::expand($original);
        if ($expanded === $original || $expanded === '') {
            return ['original' => $original];
        }

        return ['original' => $original, 'expanded' => $expanded];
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

    /**
     * URL Photon partagée avec la résolution explicite. L'hôte seul doit être
     * complété par /api : la racine renvoie du HTML avec un statut 200.
     * @param array{lat: float, lng: float}|null $depot
     * @param array<string, mixed> $config
     */
    public static function photonUrl(string $query, ?array $depot, int $limit, array $config): string
    {
        $base = rtrim((string) ($config['photon']['base_url'] ?? self::DEFAULT_PHOTON_URL), '/');
        $path = (string) (parse_url($base, PHP_URL_PATH) ?? '');
        if (!preg_match('#/api/?$#', $path)) {
            $base .= '/api';
        }
        $parameters = [
            'q' => $query,
            'lang' => (string) ($config['photon']['language'] ?? 'fr'),
            'limit' => (string) $limit,
        ];
        if ($depot !== null) {
            $parameters['lat'] = (string) $depot['lat'];
            $parameters['lon'] = (string) $depot['lng'];
        }

        return $base . '/?' . http_build_query($parameters);
    }

    /** @return list<array<string, mixed>>|null */
    public static function parse(string $body, int $status, string $source): ?array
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
        $label = self::ignLabel($properties);
        $postcode = self::text($properties['postcode'] ?? '');
        $city = self::text($properties['city'] ?? '');
        if ($label === '' && $city === '') {
            return null;
        }

        return [
            'label' => $label !== '' ? $label : $city,
            'secondary' => trim($postcode . ' ' . $city),
            'searchKey' => Abbreviations::normalize($label . ' ' . $postcode . ' ' . $city),
            'lat' => (float) $lat,
            'lng' => (float) $lng,
            'source' => 'ign',
            'type' => (string) ($properties['type'] ?? 'address'),
        ];
    }

    /** Les fournisseurs renvoient parfois un tableau de noms. */
    private static function text(mixed $value): string
    {
        if (is_array($value)) {
            $value = implode(' ', array_map('strval', $value));
        }

        return trim((string) $value);
    }

    /** @param array<string, mixed> $properties */
    private static function ignLabel(array $properties): string
    {
        foreach (['label', 'name', 'toponym'] as $field) {
            $value = $properties[$field] ?? '';
            if (is_array($value)) {
                $value = implode(' ', $value);
            }
            $value = trim((string) $value);
            if ($value !== '') {
                return $value;
            }
        }

        return '';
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
        $number = self::text($properties['housenumber'] ?? '');
        $street = self::text($properties['street'] ?? '');
        $name = self::text($properties['name'] ?? '');
        $label = trim($number . ' ' . $street);
        if ($label === '') {
            $label = $name;
        }
        if ($label === '') {
            return null;
        }
        $postcode = self::text($properties['postcode'] ?? '');
        $city = self::text($properties['city'] ?? '');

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
     * Classe l'ensemble IGN + Photon de toutes les variantes avant de couper.
     * @param array<string, array<string, list<array<string, mixed>>|null>> $byVariant
     * @param array<string, string> $variants
     * @param array{lat: float, lng: float}|null $depot
     * @return list<array<string, mixed>>
     */
    private static function rank(array $byVariant, array $variants, string $query, ?array $depot, int $limit): array
    {
        $words = array_values(array_filter(
            explode(' ', Abbreviations::expand($query)),
            static fn (string $word): bool => $word !== ''
        ));
        $uniqueWords = array_values(array_unique($words));
        $italianWanted = self::italianCityIn($query);
        $candidates = [];

        foreach ($byVariant as $variantKey => $providers) {
            foreach (['ign', 'photon'] as $source) {
                foreach ($providers[$source] ?? [] as $result) {
                    $result['variant'] = $variantKey;
                    $haystack = Abbreviations::normalize((string) ($result['label'] ?? '') . ' ' . (string) ($result['secondary'] ?? ''));
                    $present = 0;
                    $missing = [];
                    foreach ($uniqueWords as $word) {
                        if (str_contains($haystack, $word)) {
                            $present += 1;
                        } else {
                            $missing[] = $word;
                        }
                    }
                    $total = max(1, count($uniqueWords));
                    $score = ($present / $total) * 1000;
                    if ($present === count($uniqueWords)) {
                        $score += 200;
                    }
                    $score -= count($missing) * 120;
                    if ($depot !== null) {
                        $distance = self::distanceMeters(
                            (float) $depot['lat'],
                            (float) $depot['lng'],
                            (float) $result['lat'],
                            (float) $result['lng']
                        );
                        $score += max(0, 120 - $distance / 1000);
                    }
                    if ($italianWanted !== null) {
                        $haystackRaw = mb_strtolower((string) ($result['label'] ?? '') . ' ' . (string) ($result['secondary'] ?? ''), 'UTF-8');
                        if (str_contains($haystackRaw, $italianWanted)) {
                            $score += 300;
                        }
                        if ($source === 'photon' || $source === 'nominatim') {
                            $score += 40;
                        }
                    }
                    if ($source === 'ign') {
                        $score += 2;
                    }
                    $score += $variantKey === 'expanded' ? 1 : 0;
                    $candidates[] = ['result' => $result, 'score' => $score, 'source' => $source, 'missing' => $missing];
                }
            }
        }

        usort($candidates, static function (array $a, array $b): int {
            $missingComparison = count($a['missing']) <=> count($b['missing']);
            if ($missingComparison !== 0) {
                return $missingComparison;
            }
            return $b['score'] <=> $a['score'];
        });

        $results = [];
        foreach ($candidates as $candidate) {
            $result = $candidate['result'];
            unset($result['variant']);
            $duplicate = false;
            foreach ($results as $kept) {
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
            if ($duplicate) {
                continue;
            }
            $results[] = $result;
            if (count($results) >= $limit) {
                break;
            }
        }

        $landmark = Landmarks::match($query);
        if ($landmark !== null) {
            array_unshift($results, [
                'label' => (string) $landmark['label'],
                'secondary' => (string) $landmark['secondary'],
                'lat' => (float) $landmark['lat'],
                'lng' => (float) $landmark['lng'],
                'source' => 'landmark',
                'type' => 'poi',
                'searchKey' => Abbreviations::normalize((string) $landmark['label'] . ' ' . (string) $landmark['secondary']),
            ]);
        }

        return array_slice($results, 0, $limit);
    }

    private static function italianCityIn(string $query): ?string
    {
        $normalized = Abbreviations::normalize($query);
        foreach (self::ITALIAN_CITIES as $french => $italian) {
            if (str_contains($normalized, $french) || str_contains($normalized, $italian)) {
                return $italian;
            }
        }

        return null;
    }

    /** Ancien point d'entrée conservé pour les tests de fusion. */
    public static function merge(array $ign, array $photon, int $limit = 5): array
    {
        $results = self::rank(['original' => ['ign' => $ign, 'photon' => $photon]], ['original' => ''], '', null, $limit);

        return $results;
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
