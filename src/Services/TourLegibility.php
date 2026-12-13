<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Nettoyage géométrique des croisements visibles dans un ordre de tournée. */
final class TourLegibility
{
    private const MAX_PASSES = 50;
    private const EPS = 1e-12;

    public function __construct(
        private readonly float $toleranceRatio = 0.015,
        private readonly float $toleranceS = 60.0
    ) {
    }

    /**
     * Compte les paires de segments non consécutifs qui se coupent strictement.
     *
     * @param list<array{lat: float, lng: float}> $points Indice 0 = dépôt, puis arrêts dans l'ordre d'entrée.
     * @param list<int> $order Indices d'arrêts (0 = premier arrêt).
     */
    public function crossings(array $points, array $order, bool $returnToDepot): int
    {
        $projected = $this->projectSequence($points, $order, $returnToDepot);
        if (count($projected) < 4) {
            return 0;
        }

        return count($this->intersectingPairs($projected, $returnToDepot));
    }

    /**
     * Supprime les croisements par 2-opt géométrique dans la limite du plafond de coût.
     *
     * @param list<array{lat: float, lng: float}> $points Indice 0 = dépôt, puis arrêts dans l'ordre d'entrée.
     * @param list<int> $order Indices d'arrêts (0 = premier arrêt).
     * @param list<list<float>> $costMatrix
     * @return list<int>
     */
    public function clean(array $points, array $order, array $costMatrix, bool $returnToDepot): array
    {
        if (count($order) < 3) {
            return $order;
        }

        $reference = $this->sequenceCost($costMatrix, $order, $returnToDepot);
        $ceiling = max($reference * (1.0 + $this->toleranceRatio), $reference + $this->toleranceS);
        $currentOrder = array_values($order);

        for ($pass = 0; $pass < self::MAX_PASSES; $pass++) {
            $projected = $this->projectSequence($points, $currentOrder, $returnToDepot);
            $pairs = $this->intersectingPairs($projected, $returnToDepot);
            $currentCrossings = count($pairs);
            if ($currentCrossings === 0) {
                break;
            }

            $bestOrder = null;
            $bestCrossings = $currentCrossings;
            $bestCost = INF;

            foreach ($pairs as [$segA, $segB]) {
                $candidate = $currentOrder;
                $left = $segA;
                $right = $segB - 1;
                if ($left < 0 || $right >= count($candidate) || $left >= $right) {
                    continue;
                }
                $segment = array_reverse(array_slice($candidate, $left, $right - $left + 1));
                array_splice($candidate, $left, $right - $left + 1, $segment);

                $candCost = $this->sequenceCost($costMatrix, $candidate, $returnToDepot);
                if ($candCost > $ceiling + 1e-9) {
                    continue;
                }
                $candCrossings = $this->crossings($points, $candidate, $returnToDepot);
                if ($candCrossings >= $currentCrossings) {
                    continue;
                }
                if ($candCrossings < $bestCrossings
                    || ($candCrossings === $bestCrossings && $candCost < $bestCost - 1e-9)) {
                    $bestOrder = $candidate;
                    $bestCrossings = $candCrossings;
                    $bestCost = $candCost;
                }
            }

            if ($bestOrder === null) {
                break;
            }
            $currentOrder = $bestOrder;
        }

        return $currentOrder;
    }

    /**
     * @param list<array{lat: float, lng: float}> $points
     * @param list<int> $order
     * @return list<array{x: float, y: float}>
     */
    private function projectSequence(array $points, array $order, bool $returnToDepot): array
    {
        $sequence = [$points[0]];
        foreach ($order as $stopIndex) {
            $sequence[] = $points[$stopIndex + 1];
        }
        if ($returnToDepot) {
            $sequence[] = $points[0];
        }

        $meanLat = 0.0;
        foreach ($points as $point) {
            $meanLat += (float) $point['lat'];
        }
        $cosLat = cos(deg2rad($meanLat / max(1, count($points))));

        $projected = [];
        foreach ($sequence as $point) {
            $projected[] = [
                'x' => (float) $point['lng'] * $cosLat,
                'y' => (float) $point['lat'],
            ];
        }

        return $projected;
    }

    /**
     * @param list<array{x: float, y: float}> $projected
     * @return list<array{0: int, 1: int}>
     */
    private function intersectingPairs(array $projected, bool $returnToDepot): array
    {
        $segmentsCount = count($projected) - 1;
        $pairs = [];

        for ($i = 0; $i < $segmentsCount - 1; $i++) {
            for ($j = $i + 2; $j < $segmentsCount; $j++) {
                if ($returnToDepot && $i === 0 && $j === $segmentsCount - 1) {
                    continue;
                }
                if (self::segmentsIntersectStrictly(
                    $projected[$i],
                    $projected[$i + 1],
                    $projected[$j],
                    $projected[$j + 1]
                )) {
                    $pairs[] = [$i, $j];
                }
            }
        }

        return $pairs;
    }

    /**
     * @param array{x: float, y: float} $a
     * @param array{x: float, y: float} $b
     * @param array{x: float, y: float} $c
     * @param array{x: float, y: float} $d
     */
    private static function segmentsIntersectStrictly(array $a, array $b, array $c, array $d): bool
    {
        $o1 = self::orientation($a, $b, $c);
        $o2 = self::orientation($a, $b, $d);
        $o3 = self::orientation($c, $d, $a);
        $o4 = self::orientation($c, $d, $b);

        return (($o1 > self::EPS && $o2 < -self::EPS) || ($o1 < -self::EPS && $o2 > self::EPS))
            && (($o3 > self::EPS && $o4 < -self::EPS) || ($o3 < -self::EPS && $o4 > self::EPS));
    }

    /**
     * @param array{x: float, y: float} $a
     * @param array{x: float, y: float} $b
     * @param array{x: float, y: float} $c
     */
    private static function orientation(array $a, array $b, array $c): float
    {
        return ($b['x'] - $a['x']) * ($c['y'] - $a['y']) - ($b['y'] - $a['y']) * ($c['x'] - $a['x']);
    }

    /**
     * @param list<list<float>> $costMatrix
     * @param list<int> $order
     */
    private function sequenceCost(array $costMatrix, array $order, bool $returnToDepot): float
    {
        if ($order === []) {
            return 0.0;
        }

        $total = 0.0;
        $prev = 0;
        foreach ($order as $stopIndex) {
            $next = $stopIndex + 1;
            $total += (float) ($costMatrix[$prev][$next] ?? 0.0);
            $prev = $next;
        }
        if ($returnToDepot) {
            $total += (float) ($costMatrix[$prev][0] ?? 0.0);
        }

        return $total;
    }
}
