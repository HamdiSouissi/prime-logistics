<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Prediction;

use DateTimeImmutable;
use DateInterval;
use RuntimeException;

/** Prévision de fin de tournée : chaque tronçon part à l'heure réelle où il est conduit. */
final class PredictionService
{
    public function __construct(private readonly LegTimer $timer)
    {
    }

    /**
     * @param list<array{lat: float, lng: float}> $points Dépôt, arrêts, retour au dépôt.
     * @param list<int> $serviceS Durée d'arrêt en secondes, dans l'ordre des arrêts.
     * @param array<string, float> $legFactors Facteurs appris éventuels (déjà transmis par le téléphone).
     * @param bool $live False en mode économie : aucun appel TomTom pour ces tronçons.
     * @return array<string, mixed>
     */
    public function predict(
        array $points,
        string $departAt,
        array $serviceS,
        array $legFactors = [],
        bool $live = true
    ): array
    {
        if (count($points) < 2 || count($serviceS) !== count($points) - 2) {
            throw new RuntimeException('Prévision impossible : points ou durées d’arrêt incohérents.');
        }

        try {
            $time = new DateTimeImmutable($departAt);
        } catch (\Exception) {
            throw new RuntimeException('Heure de départ invalide.');
        }

        $etaAt = [];
        $legs = [];
        $drivingS = 0.0;
        $totalServiceS = 0.0;
        $delayS = 0.0;
        $source = 'tomtom';
        $reason = null;
        $last = count($points) - 1;

        for ($index = 0; $index < $last; $index++) {
            $leg = $this->timer->leg($points[$index], $points[$index + 1], $time->format(DATE_ATOM), $live);
            $factor = $this->factor($legFactors, $time);
            $duration = max(0.0, $leg['durationS'] * $factor);
            $arrival = $time->add(self::interval($duration));

            $drivingS += $duration;
            $delayS += (float) ($leg['delayS'] ?? 0);
            if ($leg['source'] !== 'tomtom') {
                $source = 'osrm-coef';
            }
            $legReason = $leg['reason'] ?? null;
            if ($reason === null && is_string($legReason) && $legReason !== '') {
                $reason = $legReason;
            }
            $legs[] = [
                'from' => $index,
                'to' => $index + 1,
                'durationS' => $duration,
                'distanceM' => (float) ($leg['distanceM'] ?? 0),
                'arriveAt' => $arrival->format(DATE_ATOM),
                'source' => $leg['source'],
                'reason' => $legReason,
            ];
            if ($index < $last - 1) {
                $etaAt[] = $arrival->format(DATE_ATOM);
                $service = max(0, (int) ($serviceS[$index] ?? 0));
                $totalServiceS += $service;
                $time = $arrival->add(self::interval($service));
            } else {
                $time = $arrival;
            }
        }

        return [
            'endAt' => $time->format(DATE_ATOM),
            'etaAt' => $etaAt,
            'legs' => $legs,
            'drivingS' => $drivingS,
            'serviceS' => $totalServiceS,
            'trafficDelayS' => $delayS,
            'source' => $source,
            'reason' => $reason,
        ];
    }

    /** @param array<string, float> $factors */
    private function factor(array $factors, DateTimeImmutable $time): float
    {
        $bucket = ((int) $time->format('N') <= 5 ? 'weekday' : 'weekend') . '-' . $time->format('H:00');
        $value = $factors[$bucket] ?? 1.0;

        return is_numeric($value) && (float) $value > 0 && (float) $value < 4 ? (float) $value : 1.0;
    }

    private static function interval(float $seconds): DateInterval
    {
        $whole = max(0, (int) round($seconds));

        return new DateInterval('PT' . $whole . 'S');
    }
}
