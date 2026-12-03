<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use RuntimeException;

/** Accès au service OSRM public : matrice de coûts puis géométrie du trajet. */
final class OsrmClient implements RoutingProvider
{
    /** @param array<string, mixed> $config Section `osrm` de la configuration. */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly GlobalThrottle $throttle,
        private readonly array $config
    ) {
    }

    public function matrix(array $points): array
    {
        $url = $this->baseUrl() . '/table/v1/' . $this->profile() . '/' . $this->coordinates($points)
            . '?annotations=duration,distance';

        $payload = $this->fetch($url);
        $durations = $this->matrixValues($payload['durations'] ?? null, count($points));
        $distances = $this->matrixValues($payload['distances'] ?? null, count($points));

        return ['durations' => $durations, 'distances' => $distances];
    }

    public function route(array $points): array
    {
        // V1.1.2 D1 : `steps=true` donne le tracé de chaque tronçon, dans l'ordre et le sens
        // du calcul ; le tracé global reste disponible pour les vues d'ensemble.
        $url = $this->baseUrl() . '/route/v1/' . $this->profile() . '/' . $this->coordinates($points)
            . '?overview=full&geometries=geojson&steps=true';

        $payload = $this->fetch($url);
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

    /** Appel sortant espacé globalement, comme imposé par le serveur OSRM de démonstration. */
    private function fetch(string $url): array
    {
        $this->throttle->wait('osrm', (float) ($this->config['global_min_interval_s'] ?? 1.0));

        $response = $this->http->get(
            $url,
            ['User-Agent: ' . (string) ($this->config['user_agent'] ?? 'PrimeLogistics/0.1')],
            (int) ($this->config['timeout'] ?? 10)
        );

        if ($response['status'] !== 200) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        $payload = json_decode($response['body'], true);
        if (!is_array($payload) || ($payload['code'] ?? null) !== 'Ok') {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        return $payload;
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
    private function matrixValues(mixed $values, int $size): array
    {
        if (!is_array($values) || count($values) !== $size) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        $matrix = [];
        foreach ($values as $row) {
            if (!is_array($row) || count($row) !== $size) {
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

    private function baseUrl(): string
    {
        $base = rtrim((string) ($this->config['base_url'] ?? ''), '/');
        if ($base === '') {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        return $base;
    }

    private function profile(): string
    {
        $profile = (string) ($this->config['profile'] ?? 'driving');
        return preg_match('/^[a-z]+$/', $profile) === 1 ? $profile : 'driving';
    }
}
