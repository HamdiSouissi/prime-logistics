<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;

/** Appel TomTom Calculate Route : durées avec trafic à une heure de départ donnée. */
final class TomTomClient
{
    private const DEFAULT_BASE_URL = 'https://api.tomtom.com/routing/1/calculateRoute';
    private const DEFAULT_TIMEOUT = 8;

    /** @param array<string, mixed> $config Section `traffic` de la configuration. */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly GlobalThrottle $throttle,
        private readonly TrafficQuota $quota,
        private readonly array $config,
        private readonly int $monthlyQuota
    ) {
    }

    /**
     * @param list<array{lat: float, lng: float}> $points Au moins deux points.
     * @return array{durationS: float, distanceM: float, delayS: float, legs: list<array<string, mixed>>, geometry: list<array{0: float, 1: float}>, geometry_source: string}
     */
    public function route(array $points, string $departAt): array
    {
        $key = trim((string) ($this->config['tomtom_key'] ?? ''));
        if ((string) ($this->config['provider'] ?? 'none') !== 'tomtom' || $key === '') {
            throw new TrafficUnavailableException(TrafficUnavailableException::DISABLED);
        }
        if (count($points) < 2) {
            throw new TrafficUnavailableException(TrafficUnavailableException::ERROR);
        }
        if (!$this->quota->allows($this->monthlyQuota, 1)) {
            throw new TrafficUnavailableException(TrafficUnavailableException::QUOTA);
        }

        $coordinates = [];
        foreach ($points as $point) {
            $coordinates[] = number_format((float) $point['lat'], 6, '.', '')
                . ',' . number_format((float) $point['lng'], 6, '.', '');
        }
        // TomTom refuse une heure passée : un départ « maintenant » (ou à quelques secondes) part en direct.
        $departTs = strtotime($departAt);
        $parameters = [
            'key' => $key,
            'traffic' => 'true',
            'departAt' => ($departTs === false || $departTs <= time() + 60) ? 'now' : $departAt,
            'travelMode' => 'car',
            'routeType' => 'fastest',
            'routeRepresentation' => 'polyline',
        ];
        $url = rtrim((string) ($this->config['base_url'] ?? self::DEFAULT_BASE_URL), '/')
            . '/' . implode(':', $coordinates) . '/json?' . http_build_query($parameters);

        $this->throttle->wait('tomtom', max(0.2, (float) ($this->config['global_min_interval_s'] ?? 0.2)));
        try {
            $response = $this->http->get(
                $url,
                ['User-Agent: PrimeLogistics/0.1 (routing)'],
                (int) ($this->config['timeout'] ?? self::DEFAULT_TIMEOUT)
            );
        } catch (\RuntimeException) {
            // Panne réseau, DNS ou délai dépassé : repli OSRM chez l'appelant.
            throw new TrafficUnavailableException(TrafficUnavailableException::ERROR);
        }
        $this->quota->consume(1);

        if ((int) ($response['status'] ?? 0) !== 200) {
            throw new TrafficUnavailableException(TrafficUnavailableException::ERROR);
        }
        $payload = json_decode((string) ($response['body'] ?? ''), true);
        $route = is_array($payload) ? ($payload['routes'][0] ?? null) : null;
        if (!is_array($route) || !is_array($route['summary'] ?? null)) {
            throw new TrafficUnavailableException(TrafficUnavailableException::ERROR);
        }
        $summary = $route['summary'];
        $duration = filter_var($summary['travelTimeInSeconds'] ?? null, FILTER_VALIDATE_FLOAT);
        $distance = filter_var($summary['lengthInMeters'] ?? null, FILTER_VALIDATE_FLOAT);
        if ($duration === false || $distance === false) {
            throw new TrafficUnavailableException(TrafficUnavailableException::ERROR);
        }

        $legs = [];
        $legs = [];
        $routeGeometry = [];
        foreach ($route['legs'] ?? [] as $leg) {
            if (!is_array($leg) || !is_array($leg['summary'] ?? null)) {
                continue;
            }
            $legDuration = filter_var($leg['summary']['travelTimeInSeconds'] ?? null, FILTER_VALIDATE_FLOAT);
            $legDistance = filter_var($leg['summary']['lengthInMeters'] ?? null, FILTER_VALIDATE_FLOAT);
            if ($legDuration === false || $legDistance === false) {
                continue;
            }
            // V1.1.2 D1 : `legs[].points` donne le tracé réel de chaque tronçon, dans l'ordre du calcul.
            $legGeometry = [];
            foreach (is_array($leg['points'] ?? null) ? $leg['points'] : [] as $point) {
                if (!is_array($point)) {
                    continue;
                }
                $latitude = filter_var($point['latitude'] ?? null, FILTER_VALIDATE_FLOAT);
                $longitude = filter_var($point['longitude'] ?? null, FILTER_VALIDATE_FLOAT);
                if ($latitude === false || $longitude === false) {
                    continue;
                }
                $pair = [(float) $longitude, (float) $latitude];
                if ($legGeometry === [] || $legGeometry[count($legGeometry) - 1] !== $pair) {
                    $legGeometry[] = $pair;
                }
                if ($routeGeometry === [] || $routeGeometry[count($routeGeometry) - 1] !== $pair) {
                    $routeGeometry[] = $pair;
                }
            }
            $legs[] = [
                'durationS' => (float) $legDuration,
                'distanceM' => (float) $legDistance,
                'geometry' => $legGeometry,
            ];
        }
        $delay = filter_var($summary['trafficDelayInSeconds'] ?? 0, FILTER_VALIDATE_FLOAT);

        return [
            'durationS' => (float) $duration,
            'distanceM' => (float) $distance,
            'delayS' => $delay === false ? 0.0 : (float) $delay,
            'legs' => $legs,
            'geometry' => $routeGeometry,
            'geometry_source' => $legs === [] ? 'endpoints' : 'tomtom-points',
        ];
    }
}
