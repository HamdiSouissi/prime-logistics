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
        $url = $this->baseUrl() . '/route/v1/' . $this->profile() . '/' . $this->coordinates($points)
            . '?overview=full&geometries=geojson&steps=false';

        $payload = $this->fetch($url);
        $routes = $payload['routes'] ?? null;
        if (!is_array($routes) || !is_array($routes[0] ?? null)) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        $route = $routes[0];
        $distance = filter_var($route['distance'] ?? null, FILTER_VALIDATE_FLOAT);
        $duration = filter_var($route['duration'] ?? null, FILTER_VALIDATE_FLOAT);
        $geometry = $route['geometry']['coordinates'] ?? null;
        if ($distance === false || $duration === false || !is_array($geometry)) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        $coordinates = [];
        foreach ($geometry as $pair) {
            if (!is_array($pair) || !isset($pair[0], $pair[1])) {
                continue;
            }
            $longitude = filter_var($pair[0], FILTER_VALIDATE_FLOAT);
            $latitude = filter_var($pair[1], FILTER_VALIDATE_FLOAT);
            if ($longitude !== false && $latitude !== false) {
                $coordinates[] = [(float) $longitude, (float) $latitude];
            }
        }

        if ($coordinates === []) {
            throw new RuntimeException('Le service de routage est momentanément indisponible.');
        }

        return [
            'distance' => (float) $distance,
            'duration' => (float) $duration,
            'geometry' => $coordinates,
        ];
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
