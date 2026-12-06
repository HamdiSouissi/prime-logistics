<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Prediction;

use DateTimeImmutable;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Services\TrafficUnavailableException;
use PrimeLogistics\Support\FileCache;
use RuntimeException;

/** Durée d'un tronçon à une heure donnée, avec cache et repli sans trafic en direct. */
final class LegTimer
{
    private const DEFAULT_COEFFICIENTS = [
        '00:00' => 1.00,
        '06:30' => 1.15,
        '07:00' => 1.45,
        '09:30' => 1.20,
        '16:00' => 1.45,
        '19:30' => 1.05,
    ];

    public function __construct(
        private readonly TomTomClient $tomtom,
        private readonly OsrmClient $osrm,
        private readonly FileCache $cache,
        private readonly array $config
    ) {
    }

    /**
     * @param array{lat: float, lng: float} $from
     * @param array{lat: float, lng: float} $to
     * @return array{durationS: float, distanceM: float, delayS: float, source: string, reason: ?string, cached: bool}
     */
    public function leg(array $from, array $to, string $departAt, bool $live = true): array
    {
        $moment = $this->moment($departAt);
        $key = 'leg:' . self::pointKey($from) . '>' . self::pointKey($to)
            . '|' . $moment->format('Y-m-d') . '|w' . $moment->format('N')
            . '|' . $moment->format('H') . ':' . (string) (intdiv((int) $moment->format('i'), 15) * 15)
            . '|' . (string) ($this->config['provider'] ?? 'osrm')
            . '|' . ($live ? 'live' : 'osrm-only');
        $cached = $this->cache->get($key);
        if (is_array($cached) && isset($cached['durationS'], $cached['source'])) {
            return [
                'durationS' => (float) $cached['durationS'],
                'distanceM' => (float) ($cached['distanceM'] ?? 0),
                'delayS' => (float) ($cached['delayS'] ?? 0),
                'source' => (string) $cached['source'],
                'reason' => isset($cached['reason']) ? (string) $cached['reason'] : null,
                'geometry' => is_array($cached['geometry'] ?? null) ? $cached['geometry'] : [],
                'cached' => true,
            ];
        }

        if (!$live) {
            // Mode économie : aucun appel TomTom, y compris pour le cache.
            $result = $this->fromOsrm($from, $to, $moment);
        } else {
            try {
                $route = $this->tomtom->route([$from, $to], $moment->format(DATE_ATOM));
                $result = [
                    'durationS' => $route['durationS'],
                    'distanceM' => $route['distanceM'],
                    'delayS' => $route['delayS'],
                    'source' => 'tomtom',
                    'reason' => null,
                    // V1.1.2 D1 : tracé réel du tronçon (`legs[].points` de TomTom).
                    'geometry' => is_array($route['geometry'] ?? null) ? $route['geometry'] : [],
                    'cached' => false,
                ];
            } catch (TrafficUnavailableException $error) {
                $result = $this->fromOsrm($from, $to, $moment, $error->reason());
            } catch (RuntimeException) {
                // V1.1.1 C6 : réseau coupé ou réponse illisible côté TomTom → repli OSRM,
                // jamais une erreur 5xx pour la prévision.
                $result = $this->fromOsrm($from, $to, $moment, TrafficUnavailableException::ERROR);
            }
        }

        $ttl = $moment->getTimestamp() > time() + 3600
            ? (int) ($this->config['cache_ttl_future'] ?? 86400)
            : (int) ($this->config['cache_ttl_live'] ?? 300);
        $this->cache->set($key, $result, $ttl);

        return $result;
    }

    /** @return array{durationS: float, distanceM: float, delayS: float, source: string, reason: ?string, geometry: list<array{0: float, 1: float}>, cached: bool} */
    private function fromOsrm(array $from, array $to, DateTimeImmutable $moment, ?string $reason = null): array
    {
        $route = $this->osrm->route([$from, $to]);
        $coefficient = $this->coefficient($moment);

        return [
            'durationS' => (float) $route['duration'] * $coefficient,
            'distanceM' => (float) $route['distance'],
            'delayS' => 0.0,
            'source' => 'osrm-coef',
            'reason' => $reason,
            'geometry' => is_array($route['geometry'] ?? null) ? $route['geometry'] : [],
            'cached' => false,
        ];
    }

    private function coefficient(DateTimeImmutable $moment): float
    {
        $coefficients = $this->config['hour_coefficients'] ?? self::DEFAULT_COEFFICIENTS;
        if (!is_array($coefficients)) {
            $coefficients = self::DEFAULT_COEFFICIENTS;
        }
        $coefficients += self::DEFAULT_COEFFICIENTS;
        uksort($coefficients, static fn (string $left, string $right): int => strcmp($left, $right));

        $hour = $moment->format('H:i');
        $value = self::DEFAULT_COEFFICIENTS['00:00'];
        foreach ($coefficients as $start => $factor) {
            if (strcmp((string) $start, $hour) > 0) {
                break;
            }
            $value = (float) $factor;
        }

        return $value > 0 ? $value : 1.0;
    }

    private function moment(string $departAt): DateTimeImmutable
    {
        try {
            return new DateTimeImmutable($departAt);
        } catch (\Exception) {
            throw new RuntimeException('Heure de départ invalide.');
        }
    }

    /** @param array{lat: float, lng: float} $point */
    private static function pointKey(array $point): string
    {
        return number_format((float) $point['lat'], 3, '.', '')
            . ',' . number_format((float) $point['lng'], 3, '.', '');
    }
}
