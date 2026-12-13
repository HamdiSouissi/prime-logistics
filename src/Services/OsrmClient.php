<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use PrimeLogistics\Support\Logger;
use RuntimeException;

/** Accès aux serveurs OSRM (FOSSGIS puis démo OSRM) : matrice cachée par couple + tracés. */
final class OsrmClient implements RoutingProvider
{
    private const DEFAULT_MATRIX_TTL_S = 604800; // 7 jours

    /** @param array<string, mixed> $config Section `osrm` de la configuration. */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly GlobalThrottle $throttle,
        private readonly array $config,
        private readonly ?FileCache $matrixCache = null
    ) {
    }

    public function matrix(array $points): array
    {
        $n = count($points);
        $durations = array_fill(0, $n, array_fill(0, $n, 0.0));
        $distances = array_fill(0, $n, array_fill(0, $n, 0.0));
        $missingSources = [];
        $missingDestinations = [];
        $fromCache = true;

        for ($i = 0; $i < $n; $i++) {
            for ($j = 0; $j < $n; $j++) {
                if ($i === $j) {
                    continue;
                }
                $cached = $this->matrixCache?->get($this->pairCacheKey($points[$i], $points[$j]));
                if (is_array($cached) && isset($cached['d'], $cached['m'])) {
                    $durations[$i][$j] = (float) $cached['d'];
                    $distances[$i][$j] = (float) $cached['m'];
                } else {
                    $fromCache = false;
                    $missingSources[$i] = true;
                    $missingDestinations[$j] = true;
                }
            }
        }

        if ($fromCache) {
            return ['durations' => $durations, 'distances' => $distances, 'source' => 'cache'];
        }

        $srcList = array_keys($missingSources);
        $dstList = array_keys($missingDestinations);
        sort($srcList);
        sort($dstList);

        $query = 'annotations=duration,distance';
        if (count($srcList) < $n || count($dstList) < $n) {
            $query .= '&sources=' . implode(';', $srcList) . '&destinations=' . implode(';', $dstList);
        }
        $path = '/table/v1/' . $this->profile() . '/' . $this->coordinates($points) . '?' . $query;
        $payload = $this->fetch($path);

        $subDurations = $this->matrixRectValues($payload['durations'] ?? null, count($srcList), count($dstList));
        $subDistances = $this->matrixRectValues($payload['distances'] ?? null, count($srcList), count($dstList));

        $ttl = max(60, (int) ($this->config['matrix_cache_ttl'] ?? self::DEFAULT_MATRIX_TTL_S));
        foreach ($srcList as $si => $i) {
            foreach ($dstList as $di => $j) {
                if ($i === $j) {
                    continue;
                }
                $dur = $subDurations[$si][$di];
                $dist = $subDistances[$si][$di];
                $durations[$i][$j] = $dur;
                $distances[$i][$j] = $dist;
                if ($dur !== null && $dist !== null) {
                    $this->matrixCache?->set(
                        $this->pairCacheKey($points[$i], $points[$j]),
                        ['d' => $dur, 'm' => $dist],
                        $ttl
                    );
                }
            }
        }

        return ['durations' => $durations, 'distances' => $distances, 'source' => 'osrm'];
    }

    public function route(array $points): array
    {
        // V1.1.2 D1 : `steps=true` donne le tracé de chaque tronçon, dans l'ordre et le sens
        // du calcul ; le tracé global reste disponible pour les vues d'ensemble.
        $path = '/route/v1/' . $this->profile() . '/' . $this->coordinates($points)
            . '?overview=full&geometries=geojson&steps=true';

        $payload = $this->fetch($path);
        $routes = $payload['routes'] ?? null;
        if (!is_array($routes) || !is_array($routes[0] ?? null)) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        $route = $routes[0];
        $distance = filter_var($route['distance'] ?? null, FILTER_VALIDATE_FLOAT);
        $duration = filter_var($route['duration'] ?? null, FILTER_VALIDATE_FLOAT);
        $geometry = $this->coordinatesOf($route['geometry']['coordinates'] ?? null);
        if ($distance === false || $duration === false || $geometry === []) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        // Tracé d'un tronçon = concaténation de ses étapes, sans point répété à la jonction.
        $legs = [];
        foreach (is_array($route['legs'] ?? null) ? $route['legs'] : [] as $leg) {
            if (!is_array($leg)) {
                continue;
            }
            $coordinates = [];
            foreach (is_array($leg['steps'] ?? null) ? $leg['steps'] : [] as $step) {
                foreach ($this->coordinatesOf($step['geometry']['coordinates'] ?? null) as $pair) {
                    if ($coordinates === [] || $coordinates[count($coordinates) - 1] !== $pair) {
                        $coordinates[] = $pair;
                    }
                }
            }
            $legs[] = [
                'distance' => is_numeric($leg['distance'] ?? null) ? (float) $leg['distance'] : 0.0,
                'duration' => is_numeric($leg['duration'] ?? null) ? (float) $leg['duration'] : 0.0,
                'geometry' => $coordinates,
            ];
        }

        return [
            'distance' => (float) $distance,
            'duration' => (float) $duration,
            'geometry' => $geometry,
            'legs' => $legs,
            'geometry_source' => $legs === [] ? 'overview' : 'osrm-steps',
        ];
    }

    /**
     * Normalise une liste GeoJSON [lng, lat] en nombres finis.
     *
     * @return list<array{0: float, 1: float}>
     */
    private function coordinatesOf(mixed $coordinates): array
    {
        if (!is_array($coordinates)) {
            return [];
        }
        $points = [];
        foreach ($coordinates as $pair) {
            if (!is_array($pair) || !isset($pair[0], $pair[1])) {
                continue;
            }
            $longitude = filter_var($pair[0], FILTER_VALIDATE_FLOAT);
            $latitude = filter_var($pair[1], FILTER_VALIDATE_FLOAT);
            if ($longitude !== false && $latitude !== false) {
                $points[] = [(float) $longitude, (float) $latitude];
            }
        }

        return $points;
    }

    /** Appel sortant multi-serveurs avec throttle par serveur et 1 nouvel essai sur 429/5xx. */
    private function fetch(string $path): array
    {
        $servers = $this->baseUrls();
        $timeout = max(1, (int) ($this->config['timeout'] ?? 8));
        $interval = (float) ($this->config['global_min_interval_s'] ?? 1.0);
        $retryDelayUs = max(0, (int) ($this->config['retry_delay_ms'] ?? 1000)) * 1000;
        $headers = ['User-Agent: ' . (string) ($this->config['user_agent'] ?? 'PrimeLogistics/0.1')];
        $lastError = 'Le service de routage est momentanément indisponible.';

        foreach ($servers as $base) {
            $throttleKey = $this->throttleKeyFor($base);
            $url = $base . $path;

            for ($attempt = 0; $attempt < 2; $attempt++) {
                if ($attempt > 0 && $retryDelayUs > 0) {
                    usleep($retryDelayUs);
                }
                $this->throttle->wait($throttleKey, $interval);
                $response = $this->http->get($url, $headers, $timeout);
                $status = (int) ($response['status'] ?? 0);

                if ($status === 200) {
                    $payload = json_decode((string) ($response['body'] ?? ''), true);
                    if (is_array($payload) && ($payload['code'] ?? null) === 'Ok') {
                        return $payload;
                    }
                    $lastError = 'Réponse OSRM invalide';
                    break; // réponse 200 non Ok : passer au serveur suivant
                }

                $lastError = "HTTP $status";
                if ($status === 429 || $status >= 500) {
                    continue; // 1 nouvel essai après 1 s sur 429/5xx
                }
                break;
            }

            (new Logger(__DIR__ . '/../../storage/logs'))->log('warning', 'OsrmClient : bascule serveur suivant', [
                'serveur' => parse_url($base, PHP_URL_HOST) ?: $throttleKey,
                'raison' => $lastError,
            ]);
        }

        throw new RuntimeException('Le service de routage est momentanément indisponible.');
    }

    /** @return list<string> */
    private function baseUrls(): array
    {
        $urls = [];
        $list = $this->config['base_urls'] ?? null;
        if (is_array($list)) {
            foreach ($list as $raw) {
                $clean = rtrim(trim((string) $raw), '/');
                if ($clean !== '' && !in_array($clean, $urls, true)) {
                    $urls[] = $clean;
                }
            }
        }
        $single = rtrim(trim((string) ($this->config['base_url'] ?? '')), '/');
        if ($single !== '' && !in_array($single, $urls, true)) {
            $urls[] = $single;
        }
        if ($urls === []) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        return $urls;
    }

    private function throttleKeyFor(string $base): string
    {
        $host = strtolower((string) (parse_url($base, PHP_URL_HOST) ?: 'osrm'));
        $slug = preg_replace('/[^a-z0-9_-]+/', '_', $host) ?: 'osrm';

        return 'osrm_' . trim($slug, '_');
    }

    /** @param array{lat: float, lng: float} $a @param array{lat: float, lng: float} $b */
    private function pairCacheKey(array $a, array $b): string
    {
        return sprintf('pair:%.5f,%.5f>%.5f,%.5f', $a['lat'], $a['lng'], $b['lat'], $b['lng']);
    }

    /** @param list<array{lat: float, lng: float}> $points */
    private function coordinates(array $points): string
    {
        return implode(';', array_map(
            static fn (array $point): string => sprintf('%.6f,%.6f', $point['lng'], $point['lat']),
            $points
        ));
    }

    /** @return list<list<float|null>> */
    private function matrixRectValues(mixed $values, int $rows, int $cols): array
    {
        if (!is_array($values) || count($values) !== $rows) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        $matrix = [];
        foreach ($values as $row) {
            if (!is_array($row) || count($row) !== $cols) {
                throw new RuntimeException('Le service de routage est momentanément indisponible.');
            }
            $cells = [];
            foreach ($row as $value) {
                if ($value === null) {
                    $cells[] = null;
                    continue;
                }
                $number = filter_var($value, FILTER_VALIDATE_FLOAT);
                if ($number === false) {
                    throw new RuntimeException('Le service de routage est momentanément indisponible.');
                }
                $cells[] = (float) $number;
            }
            $matrix[] = $cells;
        }

        return $matrix;
    }

    private function profile(): string
    {
        $profile = (string) ($this->config['profile'] ?? 'driving');
        return preg_match('/^[a-z]+$/', $profile) === 1 ? $profile : 'driving';
    }
}
