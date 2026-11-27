<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use InvalidArgumentException;

/** Résolution du TSP aller-retour : exact sous un seuil, heuristique au-delà. */
final class TspSolver
{
    private const MAX_EXACT_STOPS = 16;

    public function __construct(
        private readonly int $exactMax = 10,
        private readonly int $twoOptPasses = 12
    ) {
        if ($this->exactMax < 1 || $this->exactMax > self::MAX_EXACT_STOPS) {
            throw new InvalidArgumentException('Le seuil exact doit être compris entre 1 et 16.');
        }
    }

    /**
     * Matrices indexées par point : 0 = dépôt, 1..n = arrêts.
     *
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     * @return array{order: list<int>, cost: float, distance: float, method: string, computation_ms: float}
     */
    public function solve(array $durations, array $distances): array
    {
        $started = hrtime(true);
        $size = count($durations);
        if ($size < 1 || count($distances) !== $size) {
            throw new InvalidArgumentException('Les matrices de coûts sont incohérentes.');
        }

        foreach ($durations as $row) {
            if (!is_array($row) || count($row) !== $size) {
                throw new InvalidArgumentException('Les matrices de coûts sont incohérentes.');
            }
        }

        $stopCount = $size - 1;
        if ($stopCount === 0) {
            $order = [];
            $method = 'empty';
        } elseif ($stopCount === 1) {
            $order = [0];
            $method = 'single';
        } elseif ($stopCount <= $this->exactMax) {
            $order = $this->exact($durations, $stopCount);
            $method = 'exact';
        } else {
            $order = $this->heuristic($durations, $stopCount);
            $method = 'heuristic';
        }

        return [
            'order' => $order,
            'cost' => $this->tourCost($durations, $order),
            'distance' => $this->tourCost($distances, $order),
            'method' => $method,
            'computation_ms' => (hrtime(true) - $started) / 1_000_000,
        ];
    }

    /** Held-Karp : DP sur les sous-ensembles d'arrêts, avec reconstruction du chemin. */
    private function exact(array $durations, int $stopCount): array
    {
        $stateCount = 1 << $stopCount;
        $costs = [];
        $parents = [];

        for ($stop = 0; $stop < $stopCount; $stop++) {
            $mask = 1 << $stop;
            $costs[$mask][$stop] = (float) $durations[0][$stop + 1];
            $parents[$mask][$stop] = -1;
        }

        for ($mask = 1; $mask < $stateCount; $mask++) {
            for ($last = 0; $last < $stopCount; $last++) {
                if (($mask & (1 << $last)) === 0) {
                    continue;
                }
                $previousMask = $mask ^ (1 << $last);
                if ($previousMask === 0 || isset($costs[$mask][$last])) {
                    continue;
                }

                $best = INF;
                $bestPrevious = -1;
                for ($previous = 0; $previous < $stopCount; $previous++) {
                    if (($previousMask & (1 << $previous)) === 0) {
                        continue;
                    }
                    $candidate = $costs[$previousMask][$previous]
                        + (float) $durations[$previous + 1][$last + 1];
                    if ($candidate < $best) {
                        $best = $candidate;
                        $bestPrevious = $previous;
                    }
                }
                $costs[$mask][$last] = $best;
                $parents[$mask][$last] = $bestPrevious;
            }
        }

        $fullMask = $stateCount - 1;
        $best = INF;
        $bestLast = -1;
        for ($last = 0; $last < $stopCount; $last++) {
            $candidate = $costs[$fullMask][$last] + (float) $durations[$last + 1][0];
            if ($candidate < $best) {
                $best = $candidate;
                $bestLast = $last;
            }
        }

        $reversed = [];
        $mask = $fullMask;
        $last = $bestLast;
        while ($last >= 0) {
            $reversed[] = $last;
            $previous = $parents[$mask][$last];
            $mask ^= 1 << $last;
            $last = $previous;
        }

        return array_reverse($reversed);
    }

    /** Plus proche voisin puis 2-opt, avec un nombre de passes borné. */
    private function heuristic(array $durations, int $stopCount): array
    {
        $unvisited = range(0, $stopCount - 1);
        $order = [];
        $current = 0;

        while ($unvisited !== []) {
            $bestIndex = 0;
            $bestCost = INF;
            foreach ($unvisited as $key => $stop) {
                $cost = (float) $durations[$current][$stop + 1];
                if ($cost < $bestCost) {
                    $bestCost = $cost;
                    $bestIndex = $key;
                }
            }
            $current = $unvisited[$bestIndex] + 1;
            $order[] = $unvisited[$bestIndex];
            array_splice($unvisited, $bestIndex, 1);
        }

        $tour = array_merge([0], array_map(static fn (int $stop): int => $stop + 1, $order));
        for ($pass = 0; $pass < $this->twoOptPasses; $pass++) {
            if (!$this->improveTwoOpt($tour, $durations)) {
                break;
            }
        }

        return array_map(static fn (int $point): int => $point - 1, array_slice($tour, 1));
    }

    /** Applique la première amélioration 2-opt trouvée ; retourne false si la tournée est stable. */
    private function improveTwoOpt(array &$tour, array $durations): bool
    {
        $length = count($tour);
        $bestCost = $this->tourCostByPoints($durations, $tour);

        for ($left = 1; $left < $length - 1; $left++) {
            for ($right = $left + 1; $right < $length; $right++) {
                $candidate = $tour;
                $segment = array_reverse(array_slice($candidate, $left, $right - $left + 1));
                array_splice($candidate, $left, $right - $left + 1, $segment);
                $candidateCost = $this->tourCostByPoints($durations, $candidate);
                if ($candidateCost < $bestCost - 1e-9) {
                    $tour = $candidate;
                    return true;
                }
            }
        }

        return false;
    }

    /** @param list<int> $order Index des arrêts dans l'ordre de passage. */
    private function tourCost(array $matrix, array $order): float
    {
        $points = array_merge([0], array_map(static fn (int $stop): int => $stop + 1, $order));
        return $this->tourCostByPoints($matrix, $points);
    }

    /** @param list<int> $points Points déjà indexés, dépôt en première position. */
    private function tourCostByPoints(array $matrix, array $points): float
    {
        $total = 0.0;
        $count = count($points);
        for ($index = 0; $index < $count; $index++) {
            $from = $points[$index];
            $to = $points[($index + 1) % $count];
            $total += (float) $matrix[$from][$to];
        }

        return $total;
    }
}
