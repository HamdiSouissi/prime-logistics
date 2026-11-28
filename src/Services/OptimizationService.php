<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Services\Prediction\PredictionService;
use RuntimeException;

/** Orchestre une optimisation : matrice, résolution TSP, puis géométrie aller-retour. */
final class OptimizationService
{
    public function __construct(
        private readonly RoutingProvider $provider,
        private readonly TspSolver $solver,
        private readonly ?PredictionService $prediction = null
    ) {
    }

    /**
     * @param array{label: string, lat: float, lng: float} $depot
     * @param list<array{id: string, label: string, lat: float, lng: float}> $stops
     * @param list<int> $serviceS Durées d'arrêt par arrêt, dans l'ordre d'entrée.
     * @param array<string, float> $legFactors Facteurs appris transmis par le téléphone.
     * @param bool $liveTraffic False en mode économie : les 3 ordres sont jugés sans TomTom.
     * @return array<string, mixed>
     */
    public function optimize(
        array $depot,
        array $stops,
        ?string $departAt = null,
        array $serviceS = [],
        array $legFactors = [],
        bool $liveTraffic = true
    ): array
    {
        $points = array_merge([$depot], $stops);
        $matrix = $this->provider->matrix($points);
        $this->assertReachable($matrix, $stops);

        if (count($stops) === 1) {
            // Un seul arrêt : pas d'optimisation, simple aller-retour.
            $solution = [
                'order' => [0],
                'cost' => 2 * (float) $matrix['durations'][0][1],
                'distance' => 2 * (float) $matrix['distances'][0][1],
                'method' => 'single',
                'computation_ms' => 0.0,
            ];
        } else {
            $solution = $this->solver->solve($matrix['durations'], $matrix['distances']);
        }

        // L'ordre retenu est celui qui finit le plus tôt, pas seulement le plus court.
        $forecast = null;
        if ($departAt !== null && $this->prediction !== null && $stops !== []) {
            $bestOrder = $solution['order'];
            foreach ($this->solver->topOrders($matrix['durations'], $matrix['distances']) as $candidate) {
                $trial = $this->predictCandidate(
                    $candidate['order'], $depot, $stops, $departAt, $serviceS, $legFactors, $liveTraffic
                );
                if ($forecast === null || strcmp($trial['endAt'], $forecast['endAt']) < 0) {
                    $forecast = $trial;
                    $bestOrder = $candidate['order'];
                }
            }
            $solution['order'] = $bestOrder;
            if (!$liveTraffic) {
                // Économie : TomTom une seule fois, sur l'ordre déjà retenu avec OSRM.
                $forecast = $this->predictCandidate(
                    $bestOrder, $depot, $stops, $departAt, $serviceS, $legFactors, true
                );
            }
        }

        $orderedStops = [];
        $routePoints = [$depot];
        $sequence = ['depot'];
        foreach ($solution['order'] as $index) {
            $orderedStops[] = $stops[$index];
            $routePoints[] = $stops[$index];
            $sequence[] = $stops[$index]['id'];
        }
        $routePoints[] = $depot;
        $sequence[] = 'depot';

        $route = $this->provider->route($routePoints);
        $legs = $this->buildLegs($matrix, $sequence, $solution['order']);
        $eta = [];
        if ($forecast !== null) {
            foreach ($orderedStops as $index => $stop) {
                $eta[$stop['id']] = $forecast['etaAt'][$index] ?? null;
            }
        }
        foreach ($legs as $index => $leg) {
            $legs[$index]['geometry'] = [
                [$routePoints[$index]['lng'], $routePoints[$index]['lat']],
                [$routePoints[$index + 1]['lng'], $routePoints[$index + 1]['lat']],
            ];
        }

        return [
            'order' => $solution['order'],
            'sequence' => $sequence,
            'stops' => $orderedStops,
            'legs' => $legs,
            'distance' => $route['distance'],
            'duration' => $route['duration'],
            'geometry' => $route['geometry'],
            'method' => $solution['method'],
            'computation_ms' => $solution['computation_ms'],
            'estimated_duration' => $solution['cost'],
            'estimated_distance' => $solution['distance'],
            'eta' => $eta,
            'traffic' => [
                'used' => $forecast !== null && $forecast['source'] === 'tomtom',
                'provider' => $forecast === null ? null : $forecast['source'],
                'delayS' => $forecast === null ? 0 : (int) round($forecast['trafficDelayS']),
                'reason' => $forecast['reason'] ?? null,
            ],
            'prediction' => $forecast,
            'osrm_calls' => 2,
            'leg_geometry_source' => 'endpoints',
        ];
    }

    /**
     * Prévision d'un ordre candidat, en mode live ou OSRM seul.
     *
     * @param list<int> $order
     * @return array<string, mixed>
     */
    private function predictCandidate(
        array $order,
        array $depot,
        array $stops,
        string $departAt,
        array $serviceS,
        array $legFactors,
        bool $live
    ): array {
        $ordered = array_map(static fn (int $index): array => $stops[$index], $order);
        $points = array_merge([$depot], $ordered, [$depot]);
        $durations = array_map(
            static fn (int $index): int => max(0, (int) ($serviceS[$index] ?? 1200)),
            $order
        );

        return $this->prediction->predict($points, $departAt, $durations, $legFactors, $live);
    }

    /**
     * Durée et distance de chaque tronçon, dans l'ordre de la séquence.
     *
     * @param list<string> $sequence
     * @param list<int> $order
     * @return list<array{from: string, to: string, duration_s: float, distance_m: float, geometry: list<array{0: float, 1: float}>}>
     */
    private function buildLegs(array $matrix, array $sequence, array $order): array
    {
        $pointIndexes = array_merge([0], array_map(static fn (int $index): int => $index + 1, $order), [0]);
        $legs = [];

        for ($position = 0; $position < count($sequence) - 1; $position++) {
            $from = $pointIndexes[$position];
            $to = $pointIndexes[$position + 1];
            $legs[] = [
                'from' => $sequence[$position],
                'to' => $sequence[$position + 1],
                'duration_s' => (float) $matrix['durations'][$from][$to],
                'distance_m' => (float) $matrix['distances'][$from][$to],
            ];
        }

        return $legs;
    }

    /** Une cellule nulle signale un point inaccessible : on nomme l'adresse responsable. */
    private function assertReachable(array $matrix, array $stops): void
    {
        foreach (['durations', 'distances'] as $kind) {
            foreach ($matrix[$kind] as $from => $row) {
                foreach ($row as $to => $value) {
                    if ($value !== null) {
                        continue;
                    }
                    $index = $from > 0 ? $from - 1 : ($to > 0 ? $to - 1 : -1);
                    if ($index >= 0 && isset($stops[$index])) {
                        throw new UnreachableStopException($index, $stops[$index]['label']);
                    }
                    throw new RuntimeException('Le service de routage est momentanément indisponible.');
                }
            }
        }
    }
}
