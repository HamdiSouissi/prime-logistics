<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use RuntimeException;

/** Ordonne automatiquement une liste de points autour du dépôt (retour inclus, sans TomTom). */
final class OrdreTourneeService
{
    /** @param array<string, mixed> $tuning */
    public function __construct(
        private readonly RoutingProvider $provider,
        private readonly TspSolver $solver,
        private readonly array $tuning = []
    ) {
    }

    /**
     * @param array{lat: float, lng: float} $depot
     * @param list<array{id: string, lat: float, lng: float}> $points
     * @return list<string> Identifiants des points dans l'ordre optimisé.
     */
    public function ordonner(array $depot, array $points): array
    {
        if (count($points) < 3) {
            return array_values(array_map(static fn (array $p): string => (string) $p['id'], $points));
        }

        try {
            $allPoints = array_merge(
                [['lat' => (float) $depot['lat'], 'lng' => (float) $depot['lng']]],
                array_map(
                    static fn (array $p): array => ['lat' => (float) $p['lat'], 'lng' => (float) $p['lng']],
                    $points
                )
            );
            $matrix = $this->provider->matrix($allPoints);
            $durations = $matrix['durations'] ?? null;
            $distances = $matrix['distances'] ?? null;
            $expectedSize = count($allPoints);
            if (!is_array($durations) || !is_array($distances)
                || count($durations) !== $expectedSize || count($distances) !== $expectedSize) {
                throw new RuntimeException('Matrice routière incomplète.');
            }
            for ($i = 0; $i < $expectedSize; $i++) {
                if (!is_array($durations[$i] ?? null) || !is_array($distances[$i] ?? null)
                    || count($durations[$i]) !== $expectedSize || count($distances[$i]) !== $expectedSize) {
                    throw new RuntimeException('Ligne de matrice routière incomplète.');
                }
                for ($j = 0; $j < $expectedSize; $j++) {
                    if ($durations[$i][$j] === null || $distances[$i][$j] === null) {
                        throw new RuntimeException('Cellule nulle dans la matrice routière.');
                    }
                }
            }

            $weight = (float) ($this->tuning['distance_weight_s_per_km'] ?? 30);
            $costMatrix = RouteCostMatrix::build($durations, $distances, $weight);
            $solved = $this->solver->solve($costMatrix, $distances, true);
            $legibility = new TourLegibility(
                (float) ($this->tuning['visual_tolerance_ratio'] ?? 0.015),
                (float) ($this->tuning['visual_tolerance_s'] ?? 60.0)
            );
            $cleanOrder = $legibility->clean($allPoints, $solved['order'], $costMatrix, true);

            $orderedIds = [];
            foreach ($cleanOrder as $stopIndex) {
                $orderedIds[] = (string) $points[$stopIndex]['id'];
            }

            return $orderedIds;
        } catch (RuntimeException $error) {
            throw $error;
        } catch (\Throwable $error) {
            throw new RuntimeException('Optimisation de la tournée libre impossible.', 0, $error);
        }
    }
}
