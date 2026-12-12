<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Matrice de coût d'ordonnancement combinant temps de trajet et pénalité kilométrique. */
final class RouteCostMatrix
{
    /**
     * Construit la matrice de coût : durée (s) + distance (km) × poids (s/km), 0 sur la diagonale.
     *
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     * @return list<list<float>>
     */
    public static function build(array $durations, array $distances, float $weightSPerKm): array
    {
        if ($weightSPerKm <= 0.0) {
            return $durations;
        }

        $count = count($durations);
        $costs = [];
        for ($i = 0; $i < $count; $i++) {
            $row = [];
            for ($j = 0; $j < $count; $j++) {
                if ($i === $j) {
                    $row[] = 0.0;
                    continue;
                }
                $duration = (float) ($durations[$i][$j] ?? 0.0);
                $distanceKm = (float) ($distances[$i][$j] ?? 0.0) / 1000.0;
                $row[] = $duration + $distanceKm * $weightSPerKm;
            }
            $costs[] = $row;
        }

        return $costs;
    }
}
