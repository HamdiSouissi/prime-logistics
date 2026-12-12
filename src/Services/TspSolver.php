<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use InvalidArgumentException;

/** Résolution du TSP aller-retour : exact sous un seuil, heuristique au-delà. */
final class TspSolver
{
    private const MAX_EXACT_STOPS = 16;
    private const MAX_OR_OPT_SEGMENT = 3;

    private int $startedNs = 0;

    public function __construct(
        private readonly int $exactMax = 14,
        private readonly int $twoOptPasses = 12,
        private readonly int $multiStarts = 10,
        private readonly int $timeBudgetMs = 1500
    ) {
        if ($this->exactMax < 1 || $this->exactMax > self::MAX_EXACT_STOPS) {
            throw new InvalidArgumentException('Le seuil exact doit être compris entre 1 et 16.');
        }
        if ($this->twoOptPasses < 1 || $this->multiStarts < 1) {
            throw new InvalidArgumentException('Les passes et les départs doivent être positifs.');
        }
        if ($this->timeBudgetMs < 100) {
            throw new InvalidArgumentException('Le budget de temps doit être d’au moins 100 ms.');
        }
    }

    /**
     * Matrices indexées par point : 0 = dépôt, 1..n = arrêts.
     *
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     * @return array{order: list<int>, cost: float, distance: float, method: string, computation_ms: float}
     */
    public function solve(array $durations, array $distances, bool $returnToDepot = true): array
    {
        $started = hrtime(true);
        $this->startedNs = $started;
        $size = count($durations);
        if ($size < 1 || count($distances) !== $size) {
            throw new InvalidArgumentException('Les matrices de coûts sont incohérentes.');
        }

        foreach ($durations as $row) {
            if (!is_array($row) || count($row) !== $size) {
                throw new InvalidArgumentException('Les matrices de coûts sont incohérentes.');
            }
        }

        $solverDurations = $returnToDepot ? $durations : $this->openPathMatrix($durations);
        $stopCount = $size - 1;
        if ($stopCount === 0) {
            $order = [];
            $method = 'empty';
        } elseif ($stopCount === 1) {
            $order = [0];
            $method = 'single';
        } elseif ($stopCount <= $this->exactMax) {
            $order = $this->exact($solverDurations, $stopCount);
            $method = 'exact';
        } else {
            $order = $this->heuristic($solverDurations, $stopCount);
            $method = 'heuristic';
        }

        return [
            'order' => $order,
            'cost' => $this->tourCost($durations, $order, $returnToDepot),
            'distance' => $this->tourCost($distances, $order, $returnToDepot),
            'method' => $method,
            'computation_ms' => (hrtime(true) - $started) / 1_000_000,
        ];
    }

    /**
     * Passe finale de suppression des croisements (2-opt jusqu'à stabilité).
     *
     * @param list<int> $order
     * @param list<list<float>> $durations
     * @return list<int>
     */
    public function removeCrossings(array $order, array $durations, bool $returnToDepot = true): array
    {
        if (count($order) < 3) {
            return $order;
        }
        $eval = $returnToDepot ? $durations : $this->openPathMatrix($durations);
        $tour = array_merge([0], array_map(static fn (int $stop): int => $stop + 1, $order));
        for ($guard = 0; $guard < 500; $guard++) {
            if (!$this->improveTwoOpt($tour, $eval)) {
                break;
            }
        }

        return array_map(static fn (int $point): int => $point - 1, array_slice($tour, 1));
    }

    /** @param list<list<float>> $durations @return list<list<float>> */
    private function openPathMatrix(array $durations): array
    {
        $open = $durations;
        $size = count($open);
        for ($i = 1; $i < $size; $i++) {
            $open[$i][0] = 0.0;
        }

        return $open;
    }

    /**
     * Jusqu'à k ordres distincts : meilleur solution, départs alternatifs et
     * inversions de segments. Le tri final est laissé à l'arbitrage temporel.
     *
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     * @return list<array{order: list<int>, cost: float, distance: float}>
     */
    public function topOrders(array $durations, array $distances, int $k = 3, bool $returnToDepot = true): array
    {
        $k = max(1, min(5, $k));
        $best = $this->solve($durations, $distances, $returnToDepot);
        $stopCount = count($durations) - 1;
        if ($stopCount < 2) {
            return [[
                'order' => $best['order'],
                'cost' => $best['cost'],
                'distance' => $best['distance'],
            ]];
        }

        $eval = $returnToDepot ? $durations : $this->openPathMatrix($durations);
        $orders = [$best['order']];
        foreach ($this->startPoints($stopCount) as $start) {
            $nearest = $this->nearestNeighbor($eval, $stopCount, $start);
            $tour = array_merge([0], array_map(static fn (int $stop): int => $stop + 1, $nearest));
            $orders[] = array_map(
                static fn (int $point): int => $point - 1,
                array_slice($this->localSearch($tour, $eval), 1)
            );
        }
        for ($left = 0; $left < $stopCount - 1; $left++) {
            for ($right = $left + 1; $right < $stopCount; $right++) {
                $candidate = $best['order'];
                $segment = array_reverse(array_slice($candidate, $left, $right - $left + 1));
                array_splice($candidate, $left, $right - $left + 1, $segment);
                $orders[] = $candidate;
            }
        }

        $unique = [];
        $seen = [];
        foreach ($orders as $order) {
            $signature = self::signature($order);
            if (isset($seen[$signature])) {
                continue;
            }
            $seen[$signature] = true;
            $unique[] = [
                'order' => $order,
                'cost' => $this->tourCost($durations, $order, $returnToDepot),
                'distance' => $this->tourCost($distances, $order, $returnToDepot),
            ];
            if (count($unique) >= $k) {
                break;
            }
        }

        return $unique;
    }

    /** Signature cyclique unique, insensible à la direction du parcours. */
    private static function signature(array $order): string
    {
        $forward = implode(',', $order);
        $backward = implode(',', array_reverse($order));

        return $forward <= $backward ? $forward : $backward;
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

    /** Plus proche voisin multi-départs, affiné par 2-opt et Or-opt alternés. */
    private function heuristic(array $durations, int $stopCount): array
    {
        $starts = $this->startPoints($stopCount);
        $bestTour = null;
        $bestCost = INF;

        foreach ($starts as $start) {
            $order = $this->nearestNeighbor($durations, $stopCount, $start);
            $tour = array_merge([0], array_map(static fn (int $stop): int => $stop + 1, $order));
            $tour = $this->localSearch($tour, $durations);
            $cost = $this->tourCostByPoints($durations, $tour);
            if ($cost < $bestCost) {
                $bestCost = $cost;
                $bestTour = $tour;
            }
        }

        // Recherche locale itérée (double-bridge) tant que le budget de temps le permet et que la solution progresse.
        if ($bestTour !== null && count($bestTour) >= 5) {
            mt_srand(20261211);
            $length = count($bestTour);
            $stagnation = 0;
            while (!$this->budgetExceeded() && $stagnation < 40) {
                $cuts = [];
                while (count($cuts) < 3) {
                    $pos = mt_rand(1, $length - 1);
                    if (!in_array($pos, $cuts, true)) {
                        $cuts[] = $pos;
                    }
                }
                sort($cuts);
                [$a, $b, $c] = $cuts;
                $perturbed = array_merge(
                    array_slice($bestTour, 0, $a),
                    array_slice($bestTour, $c),
                    array_slice($bestTour, $b, $c - $b),
                    array_slice($bestTour, $a, $b - $a)
                );
                $candidate = $this->localSearch($perturbed, $durations);
                $candidateCost = $this->tourCostByPoints($durations, $candidate);
                if ($candidateCost < $bestCost - 1e-9) {
                    $bestCost = $candidateCost;
                    $bestTour = $candidate;
                    $stagnation = 0;
                } else {
                    $stagnation++;
                }
            }
        }

        return array_map(
            static fn (int $point): int => $point - 1,
            array_slice($bestTour ?? [0], 1)
        );
    }

    /**
     * Départs essayés : le dépôt puis des arrêts répartis sur la tournée.
     *
     * @return list<int|null> Index d'arrêt, ou null pour le dépôt.
     */
    private function startPoints(int $stopCount): array
    {
        $extraStarts = max(0, $this->multiStarts - 1);
        if ($extraStarts >= $stopCount) {
            return array_merge([null], range(0, $stopCount - 1));
        }

        $starts = [];
        for ($index = 0; $index < $extraStarts; $index++) {
            $starts[] = intdiv($index * $stopCount, $extraStarts);
        }

        return array_merge([null], array_values(array_unique($starts)));
    }

    /** Plus proche voisin à partir du dépôt ou d'un arrêt imposé. */
    private function nearestNeighbor(array $durations, int $stopCount, ?int $start): array
    {
        $unvisited = range(0, $stopCount - 1);
        $order = [];
        $current = 0;

        if ($start !== null) {
            $position = array_search($start, $unvisited, true);
            if ($position !== false) {
                $order[] = $start;
                $current = $start + 1;
                array_splice($unvisited, $position, 1);
            }
        }

        while ($unvisited !== []) {
            $bestPosition = 0;
            $bestCost = INF;
            foreach ($unvisited as $position => $stop) {
                $cost = (float) $durations[$current][$stop + 1];
                if ($cost < $bestCost) {
                    $bestCost = $cost;
                    $bestPosition = $position;
                }
            }
            $current = $unvisited[$bestPosition] + 1;
            $order[] = $unvisited[$bestPosition];
            array_splice($unvisited, $bestPosition, 1);
        }

        return $order;
    }

    /** Alterne 2-opt et Or-opt tant qu'une amélioration est trouvée et que le budget de temps tient. */
    private function localSearch(array $tour, array $durations): array
    {
        for ($pass = 0; $pass < 2000; $pass++) {
            if ($this->budgetExceeded()) {
                break;
            }
            $twoOpt = $this->improveTwoOpt($tour, $durations);
            if ($this->budgetExceeded()) {
                break;
            }
            $orOpt = $this->improveOrOpt($tour, $durations);
            if (!$twoOpt && !$orOpt) {
                break;
            }
        }

        return $tour;
    }

    private function budgetExceeded(): bool
    {
        if ($this->startedNs <= 0) {
            return false;
        }

        return (hrtime(true) - $this->startedNs) >= $this->timeBudgetMs * 1_000_000;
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

    /** Déplace un segment de 1 à 3 arrêts vers une meilleure position. */
    private function improveOrOpt(array &$tour, array $durations): bool
    {
        $count = count($tour);
        $bestCost = $this->tourCostByPoints($durations, $tour);
        $maxLength = min(self::MAX_OR_OPT_SEGMENT, $count - 2);

        for ($length = 1; $length <= $maxLength; $length++) {
            for ($from = 1; $from <= $count - $length; $from++) {
                $remaining = $tour;
                $segment = array_splice($remaining, $from, $length);

                for ($to = 1; $to <= count($remaining); $to++) {
                    if ($to === $from || $to === $from + $length) {
                        continue;
                    }
                    $candidate = $remaining;
                    array_splice($candidate, $to, 0, $segment);
                    $cost = $this->tourCostByPoints($durations, $candidate);
                    if ($cost < $bestCost - 1e-9) {
                        $tour = $candidate;
                        return true;
                    }
                    if ($length > 1) {
                        $reversed = $remaining;
                        array_splice($reversed, $to, 0, array_reverse($segment));
                        $revCost = $this->tourCostByPoints($durations, $reversed);
                        if ($revCost < $bestCost - 1e-9) {
                            $tour = $reversed;
                            return true;
                        }
                    }
                }
            }
        }

        return false;
    }

    /** @param list<int> $order Index des arrêts dans l'ordre de passage. */
    private function tourCost(array $matrix, array $order, bool $returnToDepot = true): float
    {
        $points = array_merge([0], array_map(static fn (int $stop): int => $stop + 1, $order));
        $total = $this->tourCostByPoints($matrix, $points);
        if (!$returnToDepot && count($points) > 1) {
            $last = $points[count($points) - 1];
            $total -= (float) $matrix[$last][0];
        }

        return $total;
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
