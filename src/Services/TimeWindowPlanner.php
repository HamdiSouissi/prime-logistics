<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use InvalidArgumentException;

/**
 * Planification sous créneaux horaires (V1.1) : simulation chronologique,
 * construction par insertion la moins coûteuse en partant des créneaux les plus
 * serrés, puis 2-opt et Or-opt. Coût d'un ordre = retard total × 10 + durée
 * totale (attentes comprises). Retourne au plus trois ordres candidats, jugés
 * ensuite par la prévision existante : jamais de refus de calculer.
 *
 * Toute la simulation est en secondes (epoch de référence = départ), sans objet
 * date par tronçon : 25 arrêts restent sous la seconde.
 */
final class TimeWindowPlanner
{
    private const LATE_WEIGHT = 10.0;
    private const MAX_CANDIDATES = 3;
    private const MAX_PASSES = 12;
    private const MAX_OR_OPT_SEGMENT = 3;
    private const DAY_S = 86400;

    private readonly int $departDaySec;
    private readonly int $departWeekday;

    /**
     * @param list<list<float>> $durations Matrice des durées brutes (secondes), indice 0 = dépôt.
     * @param list<array{start: ?string, end: ?string}> $windows Créneau par arrêt (indices d'entrée), HH:MM ou null.
     * @param list<int> $serviceS Durée d'arrêt en secondes par arrêt.
     * @param array<string, float> $legFactors Facteurs horaires appris (weekday|weekend-HH:00).
     */
    public function __construct(
        private readonly array $durations,
        private readonly array $windows,
        private readonly array $serviceS,
        DateTimeImmutable $departAt,
        private readonly array $legFactors = []
    ) {
        $stopCount = count($durations) - 1;
        if ($stopCount < 1 || count($windows) !== $stopCount || count($serviceS) !== $stopCount) {
            throw new InvalidArgumentException('Planification impossible : matrices, créneaux ou durées incohérents.');
        }

        $this->departDaySec = (int) $departAt->format('G') * 3600 + (int) $departAt->format('i') * 60;
        $this->departWeekday = (int) $departAt->format('N');
    }

    /**
     * @return list<array{order: list<int>, cost: float, lateS: float, endS: float}>
     */
    public function bestOrders(): array
    {
        $stopCount = count($this->durations) - 1;
        if ($stopCount === 1) {
            $sim = $this->simulate([0]);

            return [['order' => [0], 'cost' => $sim['cost'], 'lateS' => $sim['lateTotalS'], 'endS' => $sim['endS']]];
        }

        $best = [];
        $remember = function (array $order) use (&$best): void {
            foreach ($best as $candidate) {
                if ($candidate['order'] === $order) {
                    return;
                }
            }
            $sim = $this->simulate($order);
            $best[] = ['order' => $order, 'cost' => $sim['cost'], 'lateS' => $sim['lateTotalS'], 'endS' => $sim['endS']];
            usort($best, static fn (array $a, array $b): int => $a['cost'] <=> $b['cost']);
            $best = array_slice($best, 0, self::MAX_CANDIDATES);
        };

        // Créneaux les plus serrés d'abord : fin au plus tôt, puis début imposé.
        $tightest = range(0, count($this->windows) - 1);
        usort($tightest, function (int $a, int $b): int {
            $endA = $this->windowSeconds($this->windows[$a]['end'] ?? null) ?? self::DAY_S;
            $endB = $this->windowSeconds($this->windows[$b]['end'] ?? null) ?? self::DAY_S;
            $startA = $this->windowSeconds($this->windows[$a]['start'] ?? null) ?? 0;
            $startB = $this->windowSeconds($this->windows[$b]['start'] ?? null) ?? 0;

            return $endA <=> $endB ?: $startA <=> $startB ?: $a <=> $b;
        });

        // Construction : insertion à la position la moins coûteuse, serrés d'abord.
        $order = [$tightest[0]];
        foreach (array_slice($tightest, 1) as $stop) {
            $order = $this->cheapestInsertion($order, $stop);
        }
        $remember($order);
        $this->localSearch($order, $remember);

        // Départs alternatifs, plafonnés pour rester sous la seconde à 25 arrêts :
        // un premier arrêt imposé par passage.
        $startCount = min(5, count($tightest));
        foreach (array_slice($tightest, 0, $startCount) as $start) {
            if ($start === $tightest[0]) {
                continue;
            }
            $seed = [$start];
            foreach ($tightest as $stop) {
                if ($stop !== $start) {
                    $seed = $this->cheapestInsertion($seed, $stop);
                }
            }
            $remember($seed);
            $this->localSearch($seed, $remember);
        }

        if ($best === []) {
            $order = range(0, count($this->windows) - 1);
            $sim = $this->simulate($order);
            $best[] = ['order' => $order, 'cost' => $sim['cost'], 'lateS' => $sim['lateTotalS'], 'endS' => $sim['endS']];
        }

        return $best;
    }

    /**
     * Amélioration locale sous créneaux à partir d'un ordre de départ donné (solveur TSP).
     *
     * @param list<int> $seedOrder
     * @return list<array{order: list<int>, cost: float, lateS: float, endS: float}>
     */
    public function localSearchFrom(array $seedOrder): array
    {
        $best = [];
        $remember = function (array $order) use (&$best): void {
            foreach ($best as $candidate) {
                if ($candidate['order'] === $order) {
                    return;
                }
            }
            $sim = $this->simulate($order);
            $best[] = ['order' => $order, 'cost' => $sim['cost'], 'lateS' => $sim['lateTotalS'], 'endS' => $sim['endS']];
            usort($best, static fn (array $a, array $b): int => $a['cost'] <=> $b['cost']);
            $best = array_slice($best, 0, self::MAX_CANDIDATES);
        };

        $order = array_values($seedOrder);
        $remember($order);
        $this->localSearch($order, $remember);

        return $best;
    }

    /**
     * Simulation chronologique d'un ordre : attente avant ouverture, retard après
     * fermeture, tout en secondes relatives au départ.
     *
     * @param list<int> $order
     * @return array{
     *   arrivalS: list<float>, waitS: list<float>, lateS: list<float>, lateTotalS: float,
     *   windowOk: list<bool>, endS: float, drivingS: float, cost: float
     * }
     */
    public function simulate(array $order): array
    {
        $stopCount = count($this->durations) - 1;
        $arrivalS = [];
        $waitS = [];
        $lateS = [];
        $windowOk = [];
        $elapsed = 0.0;
        $current = 0;
        $drivingS = 0.0;
        $lateTotalS = 0.0;

        foreach ($order as $stop) {
            if ($stop < 0 || $stop >= $stopCount) {
                throw new InvalidArgumentException('Ordre invalide pour la simulation.');
            }
            $raw = (float) $this->durations[$current][$stop + 1];
            $duration = $raw * $this->factorAt($elapsed);
            $drivingS += $duration;
            $elapsed += $duration;

            // Audit QUA-02 : instant d'arrivée en secondes depuis minuit du JOUR DU
            // DÉPART, sans modulo 24 h. Les créneaux portent sur ce jour-là : une
            // arrivée après minuit (ex. 00:30 = 88 200 s) est bien un retard sur un
            // créneau 08:00–12:00, et non une « avance » avec attente au lendemain.
            $secOfDay = $this->departDaySec + $elapsed;

            $window = $this->windows[$stop];
            $wait = 0.0;
            $late = 0.0;
            $start = $this->windowSeconds($window['start'] ?? null);
            if ($start !== null && $secOfDay < $start) {
                $wait = $start - $secOfDay;
                $secOfDay = (float) $start;
                $elapsed += $wait;
            }
            $end = $this->windowSeconds($window['end'] ?? null);
            if ($end !== null && $secOfDay > $end) {
                $late = $secOfDay - $end;
                $lateTotalS += $late;
            }

            $arrivalS[] = $elapsed;
            $waitS[] = $wait;
            $lateS[] = $late;
            $windowOk[] = $late === 0.0;
            $elapsed += max(0, (int) ($this->serviceS[$stop] ?? 0));
            $current = $stop + 1;
        }

        $endS = $elapsed;
        $cost = self::LATE_WEIGHT * $lateTotalS + $endS;

        return [
            'arrivalS' => $arrivalS,
            'waitS' => $waitS,
            'lateS' => $lateS,
            'lateTotalS' => $lateTotalS,
            'windowOk' => $windowOk,
            'endS' => $endS,
            'drivingS' => $drivingS,
            'cost' => $cost,
        ];
    }

    private function cheapestInsertion(array $order, int $stop): array
    {
        $bestOrder = null;
        $bestCost = INF;
        for ($position = 0; $position <= count($order); $position++) {
            $candidate = $order;
            array_splice($candidate, $position, 0, [$stop]);
            $cost = $this->simulate($candidate)['cost'];
            if ($cost < $bestCost - 1e-9) {
                $bestCost = $cost;
                $bestOrder = $candidate;
            }
        }

        return $bestOrder ?? array_merge($order, [$stop]);
    }

    /** Alterne 2-opt et Or-opt tant qu'une amélioration est trouvée. */
    private function localSearch(array &$order, callable $remember): void
    {
        for ($pass = 0; $pass < self::MAX_PASSES; $pass++) {
            $improved = $this->improveTwoOpt($order, $remember);
            $improved = $this->improveOrOpt($order, $remember) || $improved;
            $improved = $this->improveSwap($order, $remember) || $improved;
            if (!$improved) {
                return;
            }
        }
    }

    /** Échange de deux arrêts ; retourne false si aucune amélioration. */
    private function improveSwap(array &$order, callable $remember): bool
    {
        $length = count($order);
        $bestCost = $this->simulate($order)['cost'];
        for ($i = 0; $i < $length - 1; $i++) {
            for ($j = $i + 1; $j < $length; $j++) {
                $candidate = $order;
                [$candidate[$i], $candidate[$j]] = [$candidate[$j], $candidate[$i]];
                $cost = $this->simulate($candidate)['cost'];
                if ($cost < $bestCost - 1e-9) {
                    $order = $candidate;
                    $remember($order);
                    return true;
                }
            }
        }

        return false;
    }

    /** Applique la première amélioration 2-opt trouvée ; retourne false si stable. */
    private function improveTwoOpt(array &$order, callable $remember): bool
    {
        $length = count($order);
        $bestCost = $this->simulate($order)['cost'];

        for ($left = 0; $left < $length - 1; $left++) {
            for ($right = $left + 1; $right < $length; $right++) {
                $candidate = $order;
                $segment = array_reverse(array_slice($candidate, $left, $right - $left + 1));
                array_splice($candidate, $left, $right - $left + 1, $segment);
                $cost = $this->simulate($candidate)['cost'];
                if ($cost < $bestCost - 1e-9) {
                    $order = $candidate;
                    $remember($order);
                    return true;
                }
            }
        }

        return false;
    }

    /** Déplace un segment de 1 à 3 arrêts vers une meilleure position. */
    private function improveOrOpt(array &$order, callable $remember): bool
    {
        $count = count($order);
        $bestCost = $this->simulate($order)['cost'];
        $maxLength = min(self::MAX_OR_OPT_SEGMENT, $count - 1);

        for ($length = 1; $length <= $maxLength; $length++) {
            for ($from = 0; $from <= $count - $length; $from++) {
                $remaining = $order;
                $segment = array_splice($remaining, $from, $length);

                for ($to = 0; $to <= count($remaining); $to++) {
                    if ($to === $from || $to === $from + $length) {
                        continue;
                    }
                    $candidate = $remaining;
                    array_splice($candidate, $to, 0, $segment);
                    $cost = $this->simulate($candidate)['cost'];
                    if ($cost < $bestCost - 1e-9) {
                        $order = $candidate;
                        $remember($order);
                        return true;
                    }
                }
            }
        }

        return false;
    }

    /** Facteur horaire au moment du départ d'un tronçon, identique à la prévision. */
    private function factorAt(float $elapsed): float
    {
        if ($this->legFactors === []) {
            return 1.0;
        }
        $secOfDay = fmod($this->departDaySec + $elapsed, self::DAY_S);
        if ($secOfDay < 0) {
            $secOfDay += self::DAY_S;
        }
        $dayOffset = (int) floor(($this->departDaySec + $elapsed) / self::DAY_S);
        $weekday = (($this->departWeekday - 1 + $dayOffset) % 7 + 7) % 7 + 1;
        $bucket = ($weekday <= 5 ? 'weekday' : 'weekend') . '-' . sprintf('%02d:00', intdiv((int) $secOfDay, 3600));
        $value = $this->legFactors[$bucket] ?? 1.0;

        return is_numeric($value) && (float) $value > 0 && (float) $value < 4 ? (float) $value : 1.0;
    }

    /** « 07:00 » → 25200 ; toute autre valeur → null. */
    private function windowSeconds(?string $time): ?int
    {
        if ($time === null || preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $time, $m) !== 1) {
            return null;
        }

        return (int) $m[1] * 3600 + (int) $m[2] * 60;
    }
}
