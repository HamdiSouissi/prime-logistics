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
     * @param list<array{start: ?string, end: ?string}> $windows Créneau par arrêt (V1.1) : attente avant
     *     ouverture, retard après fermeture ; un tronçon de retour n'a jamais de créneau.
     * @param bool $finalService Chemin ouvert : le dernier point est un arrêt qui garde son service.
     * @return array<string, mixed>
     */
    public function predict(
        array $points,
        string $departAt,
        array $serviceS,
        array $legFactors = [],
        bool $live = true,
        array $windows = [],
        bool $finalService = false
    ): array {
        $stopsCount = $finalService ? count($points) - 1 : count($points) - 2;
        if (count($points) < 2 || count($serviceS) !== $stopsCount
            || ($windows !== [] && count($windows) !== $stopsCount)) {
            throw new RuntimeException('Prévision impossible : points ou durées d’arrêt incohérents.');
        }

        try {
            $time = new DateTimeImmutable($departAt);
        } catch (\Exception) {
            throw new RuntimeException('Heure de départ invalide.');
        }

        $etaAt = [];
        $arrivals = [];
        $legs = [];
        $drivingS = 0.0;
        $totalServiceS = 0.0;
        $waitTotalS = 0.0;
        $lateTotalS = 0.0;
        $delayS = 0.0;
        $source = 'tomtom';
        $reason = null;
        $last = count($points) - 1;

        for ($index = 0; $index < $last; $index++) {
            $leg = $this->timer->leg($points[$index], $points[$index + 1], $time->format(DATE_ATOM), $live);
            $factor = $this->factor($legFactors, $time);
            $duration = max(0.0, $leg['durationS'] * $factor);
            $reach = $time->add(self::interval($duration));
            $drivingS += $duration;
            $delayS += (float) ($leg['delayS'] ?? 0);
            if ($leg['source'] !== 'tomtom') {
                $source = 'osrm-coef';
            }
            $legReason = $leg['reason'] ?? null;
            if ($reason === null && is_string($legReason) && $legReason !== '') {
                $reason = $legReason;
            }

            // V1.1 : le point d'arrivée est un arrêt sauf retour final au dépôt.
            $isStop = $index < $last - 1 || $finalService;
            $window = $isStop && $windows !== [] ? ($windows[$index] ?? null) : null;
            $wait = 0.0;
            $late = 0.0;
            $arrival = $reach;
            if ($window !== null && (($window['start'] ?? null) !== null || ($window['end'] ?? null) !== null)) {
                $start = $this->limit($window['start'] ?? null, $arrival);
                if ($start !== null && $arrival < $start) {
                    $wait = $start->getTimestamp() - $arrival->getTimestamp();
                    $arrival = $start;
                }
                $end = $this->limit($window['end'] ?? null, $arrival);
                if ($end !== null && $arrival > $end) {
                    $late = $arrival->getTimestamp() - $end->getTimestamp();
                }
                $waitTotalS += $wait;
                $lateTotalS += $late;
            }

            $legs[] = [
                'from' => $index,
                'to' => $index + 1,
                'durationS' => $duration,
                'distanceM' => (float) ($leg['distanceM'] ?? 0),
                'arriveAt' => $arrival->format(DATE_ATOM),
                'source' => $leg['source'],
                'reason' => $legReason,
                'geometry' => is_array($leg['geometry'] ?? null) ? $leg['geometry'] : [],
            ];
            if ($isStop) {
                $etaAt[] = $arrival->format(DATE_ATOM);
                $arrivals[] = [
                    'arrival' => $arrival->format(DATE_ATOM),
                    'wait_min' => (int) round($wait / 60),
                    'late_min' => (int) round($late / 60),
                    'window_ok' => $late === 0.0,
                ];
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
            'arrivals' => $arrivals,
            'legs' => $legs,
            'drivingS' => $drivingS,
            'serviceS' => $totalServiceS,
            'waitS' => $waitTotalS,
            'lateS' => $lateTotalS,
            'late_total_min' => (int) round($lateTotalS / 60),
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

    /** Limite de créneau convertie en DateTimeImmutable le jour du passage. */
    private function limit(?string $time, DateTimeImmutable $reference): ?DateTimeImmutable
    {
        if ($time === null || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            return null;
        }
        [$hour, $minute] = array_map('intval', explode(':', $time));

        return $reference->setTime($hour, $minute);
    }

    private static function interval(float $seconds): DateInterval
    {
        $whole = max(0, (int) round($seconds));

        return new DateInterval('PT' . $whole . 'S');
    }
}
