<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Support\Logger;
use RuntimeException;

/** Orchestre une optimisation : matrice, résolution TSP, puis géométrie aller-retour. */
final class OptimizationService
{
    public function __construct(
        private readonly RoutingProvider $provider,
        private readonly TspSolver $solver,
        private readonly ?PredictionService $prediction = null,
        private readonly int $minGainS = 300,
        private readonly array $tuning = []
    ) {
    }

    /**
     * @param array{label: string, lat: float, lng: float} $depot
     * @param list<array{id: string, label: string, lat: float, lng: float}> $stops
     * @param list<int> $serviceS Durées d'arrêt par arrêt, dans l'ordre d'entrée.
     * @param array<string, float> $legFactors Facteurs appris transmis par le téléphone.
     * @param bool $liveTraffic False en mode économie : les 3 ordres sont jugés sans TomTom.
     * @param list<int>|null $fixedOrder Ordre choisi par le livreur (indices d'entrée) : aucune optimisation.
     * @param list<array{start: ?string, end: ?string}> $windows Créneau par arrêt (indices d'entrée), V1.1.
     * @param bool $returnToDepot False : départ du dépôt, fin au dernier arrêt choisi par l'optimiseur.
     * @param array{lat: float, lng: float}|null $home Domicile : trajet de retour calculé à part, hors totaux.
     * @return array<string, mixed>
     */
    public function optimize(
        array $depot,
        array $stops,
        ?string $departAt = null,
        array $serviceS = [],
        array $legFactors = [],
        bool $liveTraffic = true,
        ?array $fixedOrder = null,
        array $windows = [],
        bool $returnToDepot = true,
        ?array $home = null
    ): array {
        $started = hrtime(true);
        $points = array_merge([$depot], $stops);
        $localFallback = false;
        try {
            $matrix = $this->provider->matrix($points);
            $this->assertReachable($matrix, $stops);
        } catch (UnreachableStopException $unreachable) {
            throw $unreachable;
        } catch (RuntimeException $routingError) {
            $localFallback = true;
            $matrix = $this->localMatrix($points);
            (new Logger(__DIR__ . '/../../storage/logs'))->log('warning', 'OptimizationService : repli matrice locale', [
                'message' => $routingError->getMessage(),
                'stops' => count($stops),
            ]);
        }
        $matrixSource = $localFallback ? 'approx' : (string) ($matrix['source'] ?? 'osrm');
        $distanceWeightSPerKm = (float) ($this->tuning['distance_weight_s_per_km'] ?? 30);
        $costMatrix = RouteCostMatrix::build($matrix['durations'], $matrix['distances'], $distanceWeightSPerKm);
        $legibility = new TourLegibility(
            (float) ($this->tuning['visual_tolerance_ratio'] ?? 0.015),
            (float) ($this->tuning['visual_tolerance_s'] ?? 60.0)
        );
        $depart = $departAt !== null ? new DateTimeImmutable($departAt) : null;
        // Créneaux normalisés : un par arrêt, tableaux complets (l'API peut envoyer un tableau creux).
        $windows = array_map(static function ($window): array {
            return ['start' => is_array($window) ? ($window['start'] ?? null) : null, 'end' => is_array($window) ? ($window['end'] ?? null) : null];
        }, array_pad($windows, count($stops), null));
        $windowed = $this->hasConstraint($windows);

        $simulate = static function (array $order) use ($matrix, $windows, $serviceS, $depart, $legFactors): ?array {
            if ($depart === null) {
                return null;
            }
            $planner = new TimeWindowPlanner($matrix['durations'], $windows, $serviceS, $depart, $legFactors);

            return $planner->simulate($order);
        };

        if ($fixedOrder !== null) {
            // « Réorganiser » : l'ordre du livreur est respecté tel quel, seule la prévision est recalculée.
            $solution = [
                'order' => $fixedOrder,
                'cost' => $this->sequenceTotal($matrix['durations'], $fixedOrder, $returnToDepot),
                'distance' => $this->sequenceTotal($matrix['distances'], $fixedOrder, $returnToDepot),
                'method' => 'manual',
                'computation_ms' => 0.0,
            ];
        } elseif (count($stops) === 1) {
            // Un seul arrêt : pas d'optimisation.
            $solution = [
                'order' => [0],
                'cost' => ($returnToDepot ? 2 : 1) * (float) $matrix['durations'][0][1],
                'distance' => ($returnToDepot ? 2 : 1) * (float) $matrix['distances'][0][1],
                'method' => 'single',
                'computation_ms' => 0.0,
            ];
        } else {
            // Solveur unique (circuit fermé et chemin ouvert) sur la matrice de coût d'ordonnancement.
            $solution = $this->solver->solve($costMatrix, $matrix['distances'], $returnToDepot);
            $solution['cost'] = $this->sequenceTotal($matrix['durations'], $solution['order'], $returnToDepot);
            if (count($stops) >= 3) {
                $solution['order'] = $legibility->clean($points, $solution['order'], $costMatrix, $returnToDepot);
                $solution['cost'] = $this->sequenceTotal($matrix['durations'], $solution['order'], $returnToDepot);
                $solution['distance'] = $this->sequenceTotal($matrix['distances'], $solution['order'], $returnToDepot);
            }
            if ($windowed) {
                $solution['method'] = 'windowed';
                if ($depart !== null) {
                    $baseSim = $simulate($solution['order']);
                    $totalWaitS = $baseSim !== null ? (float) array_sum($baseSim['waitS']) : 0.0;
                    if ($baseSim !== null && ($baseSim['lateTotalS'] > 0.0 || $totalWaitS >= (float) $this->minGainS)) {
                        $finTotale = static function (array $order, float $endS) use ($matrix, $returnToDepot): float {
                            if (!$returnToDepot || $order === []) {
                                return $endS;
                            }
                            $last = $order[count($order) - 1];

                            return $endS + (float) ($matrix['durations'][$last + 1][0] ?? 0.0);
                        };
                        $planner = new TimeWindowPlanner($matrix['durations'], $windows, $serviceS, $depart, $legFactors);
                        $seeded = $planner->localSearchFrom($solution['order']);
                        $candidates = array_merge($seeded, $planner->bestOrders());
                        usort($candidates, static fn (array $a, array $b): int => $a['cost'] <=> $b['cost']);
                        $bestCand = $candidates[0];
                        $baseEnd = $finTotale($solution['order'], (float) $baseSim['endS']);
                        $candEnd = $finTotale($bestCand['order'], (float) $bestCand['endS']);
                        $amelioreRetard = $bestCand['lateS'] < $baseSim['lateTotalS'] - 1e-6;
                        $gainFinSuffisant = $bestCand['lateS'] <= $baseSim['lateTotalS'] + 1e-6
                            && ($baseEnd - $candEnd) >= (float) $this->minGainS;
                        if ($amelioreRetard || $gainFinSuffisant) {
                            $cleanOrder = $legibility->clean($points, $bestCand['order'], $costMatrix, $returnToDepot);
                            $cleanSim = $simulate($cleanOrder);
                            if ($cleanSim !== null
                                && $cleanSim['lateTotalS'] <= $bestCand['lateS'] + 1e-6
                                && $finTotale($cleanOrder, (float) $cleanSim['endS']) <= $candEnd + 1e-6) {
                                $bestCand['order'] = $cleanOrder;
                            }
                            $solution = [
                                'order' => $bestCand['order'],
                                'cost' => $this->sequenceTotal($matrix['durations'], $bestCand['order'], $returnToDepot),
                                'distance' => $this->sequenceTotal($matrix['distances'], $bestCand['order'], $returnToDepot),
                                'method' => 'windowed',
                                'computation_ms' => (hrtime(true) - $started) / 1_000_000,
                                'candidates' => array_slice($candidates, 0, 3),
                            ];
                        }
                    }
                }
            }
        }

        // L'ordre de référence est conservé sauf gain TomTom ≥ min_gain_s (300 s) sans retard supplémentaire.
        $forecast = null;
        $elapsedS = static fn (): float => (hrtime(true) - $started) / 1_000_000_000;
        if (!$localFallback && $fixedOrder !== null && $depart !== null && $this->prediction !== null) {
            try {
                $forecast = $this->predictCandidate(
                    $fixedOrder, $depot, $stops, $departAt, $serviceS, $legFactors, $liveTraffic, $returnToDepot, $windows, $windowed
                );
            } catch (\Throwable) {
                $forecast = null;
            }
        } elseif (!$localFallback && $depart !== null && $this->prediction !== null && $stops !== []) {
            $bestOrder = $solution['order'];
            $candidates = $solution['candidates'] ?? null;
            try {
                $refSim = $simulate($bestOrder);
                $refForecast = $this->predictCandidate(
                    $bestOrder, $depot, $stops, $departAt, $serviceS, $legFactors, $liveTraffic, $returnToDepot, $windows, $windowed
                );
                $refForecast['late_total_min'] = $refSim !== null ? (int) round($refSim['lateTotalS'] / 60) : 0;
                $forecast = $refForecast;
                $refEndTs = strtotime((string) ($refForecast['endAt'] ?? '')) ?: 0;
                $bestEndTs = $refEndTs;
                $refLateMin = $refForecast['late_total_min'];

                $refCost = $this->sequenceTotal($costMatrix, $solution['order'], $returnToDepot);
                $refCrossings = $legibility->crossings($points, $solution['order'], $returnToDepot);
                $refDriveS = $this->sequenceTotal($matrix['durations'], $solution['order'], $returnToDepot);
                $altMaxCostRatio = (float) ($this->tuning['alt_max_cost_ratio'] ?? 1.03);
                $altMinGainRatio = (float) ($this->tuning['alt_min_gain_ratio'] ?? 0.03);
                $minGain = max((float) $this->minGainS, $refDriveS * $altMinGainRatio);

                $altCandidates = $candidates ?? $this->solver->topOrders($costMatrix, $matrix['distances'], 3, $returnToDepot);
                foreach ($altCandidates as $candidate) {
                    $candidate['order'] = $legibility->clean($points, $candidate['order'], $costMatrix, $returnToDepot);
                    if ($candidate['order'] === $solution['order']) {
                        continue;
                    }
                    if ($this->sequenceTotal($costMatrix, $candidate['order'], $returnToDepot) > $refCost * $altMaxCostRatio + 1e-9) {
                        continue;
                    }
                    if ($legibility->crossings($points, $candidate['order'], $returnToDepot) > $refCrossings) {
                        continue;
                    }
                    if ($elapsedS() > 10.0) {
                        break;
                    }
                    $sim = $simulate($candidate['order']);
                    $trial = $this->predictCandidate(
                        $candidate['order'], $depot, $stops, $departAt, $serviceS, $legFactors, $liveTraffic, $returnToDepot, $windows, $windowed
                    );
                    $trialLateMin = $sim !== null ? (int) round($sim['lateTotalS'] / 60) : 0;
                    $trial['late_total_min'] = $trialLateMin;
                    $trialEndTs = strtotime((string) ($trial['endAt'] ?? '')) ?: 0;
                    $gainVsRef = $refEndTs > 0 && $trialEndTs > 0 ? ($refEndTs - $trialEndTs) : 0;

                    $betterLate = $trialLateMin < $forecast['late_total_min'];
                    $enoughGain = $trialLateMin <= $refLateMin
                        && $trialLateMin <= $forecast['late_total_min']
                        && $gainVsRef >= $minGain
                        && ($bestEndTs === 0 || $trialEndTs < $bestEndTs);

                    if ($betterLate || $enoughGain) {
                        $forecast = $trial;
                        $bestOrder = $candidate['order'];
                        if ($trialEndTs > 0) {
                            $bestEndTs = $trialEndTs;
                        }
                    }
                }
                $solution['order'] = $bestOrder;
                if (!$liveTraffic && $elapsedS() <= 12.0) {
                    $forecast = $this->predictCandidate(
                        $bestOrder, $depot, $stops, $departAt, $serviceS, $legFactors, true, $returnToDepot, $windows, $windowed
                    );
                }
            } catch (\Throwable) {
                $forecast = null;
            }
        }

        $order = $solution['order'];
        $orderedStops = [];
        $routePoints = [$depot];
        $sequence = ['depot'];
        foreach ($order as $index) {
            $orderedStops[] = $stops[$index];
            $routePoints[] = $stops[$index];
            $sequence[] = $stops[$index]['id'];
        }
        if ($returnToDepot) {
            $routePoints[] = $depot;
            $sequence[] = 'depot';
        }

        // V1.1.2 D1 : chaque tronçon porte son tracé réel. Ordre de préférence : étapes OSRM
        // (`steps=true`), tracé TomTom de la prévision (`legs[].points`), puis, en dernier
        // recours seulement, une droite signalée « approximate » (pointillés gris côté téléphone).
        $straight = static fn (array $point): array => [$point['lng'], $point['lat']];
        if ($localFallback) {
            $route = [
                'distance' => (float) $solution['distance'],
                'duration' => (float) $solution['cost'],
                'geometry' => [],
                'legs' => [],
            ];
        } else {
            try {
                $route = $this->provider->route($routePoints);
            } catch (\RuntimeException) {
                $route = [
                    'distance' => (float) $solution['distance'],
                    'duration' => (float) $solution['cost'],
                    'geometry' => [],
                    'legs' => [],
                ];
            }
        }
        $eta = [];
        $arrivals = [];
        $sim = $simulate($order);
        if ($forecast !== null) {
            foreach ($orderedStops as $index => $stop) {
                $eta[$stop['id']] = $forecast['etaAt'][$index] ?? null;
            }
            $arrivals = $this->arrivalDetail($forecast, $order, $windows, $orderedStops);
        } elseif ($sim !== null) {
            foreach ($orderedStops as $index => $stop) {
                $eta[$stop['id']] = $depart->modify(sprintf('+%d seconds', (int) ceil($sim['arrivalS'][$index])))->format(DATE_ATOM);
            }
            $arrivals = $this->simArrivalDetail($sim, $orderedStops, $depart);
        }
        $legs = $this->buildLegs($matrix, $sequence, $order, $returnToDepot);
        $routeLegs = is_array($route['legs'] ?? null) && count($route['legs']) === count($legs) ? $route['legs'] : [];
        $forecastLegs = is_array($forecast['legs'] ?? null) && count($forecast['legs']) === count($legs) ? $forecast['legs'] : [];
        $geometryApproximate = false;
        $geometrySource = null;
        foreach ($legs as $index => $leg) {
            $legGeometry = $routeLegs[$index]['geometry'] ?? [];
            $source = $route['geometry_source'] ?? 'osrm-steps';
            if (!is_array($legGeometry) || count($legGeometry) < 2) {
                $legGeometry = $forecastLegs[$index]['geometry'] ?? [];
                $source = 'tomtom-points';
            }
            $approximate = !is_array($legGeometry) || count($legGeometry) < 2;
            if ($approximate) {
                $legGeometry = [$straight($routePoints[$index]), $straight($routePoints[$index + 1])];
                $geometryApproximate = true;
            } elseif ($geometrySource === null) {
                $geometrySource = $source;
            }
            $legs[$index]['geometry'] = $legGeometry;
            $legs[$index]['approximate'] = $approximate;
        }
        // Tracé d'ensemble (cadrage, historique) : concaténation des tronçons, dans l'ordre du plan.
        $routeGeometry = [];
        foreach ($legs as $leg) {
            foreach ($leg['geometry'] as $pair) {
                if ($routeGeometry === [] || $routeGeometry[count($routeGeometry) - 1] !== $pair) {
                    $routeGeometry[] = $pair;
                }
            }
        }

        $lateTotalMin = 0;
        $lateStops = [];
        foreach ($arrivals as $detail) {
            if ($detail['late_min'] > 0) {
                $lateStops[] = $detail['id'];
            }
            $lateTotalMin += $detail['late_min'];
        }
        $endTime = $forecast['endAt']
            ?? ($sim !== null && $depart !== null
                ? $depart->modify(sprintf('+%d seconds', (int) ceil($sim['endS'])))->format(DATE_ATOM)
                : null);

        $homeLeg = null;
        $osrmCalls = $localFallback ? 0 : 2;
        if ($home !== null && $endTime !== null && !$localFallback) {
            try {
                $homeLeg = $this->homeLeg($routePoints, $home, $endTime, $legFactors);
                $osrmCalls += 1;
            } catch (\Throwable) {
                $homeLeg = null;
            }
        }

        return [
            'order' => $order,
            'sequence' => $sequence,
            'stops' => $orderedStops,
            'legs' => $legs,
            'distance' => $route['distance'],
            'duration' => $route['duration'],
            'geometry' => is_array($route['geometry'] ?? null) && count($route['geometry']) >= 2 ? $route['geometry'] : $routeGeometry,
            'method' => $localFallback ? 'local-fallback' : $solution['method'],
            'computation_ms' => $solution['computation_ms'],
            'estimated_duration' => $solution['cost'],
            'estimated_distance' => $solution['distance'],
            'eta' => $eta,
            // V1.1 : créneaux horaires — arrivée effective, attente, retard, fenêtre respectée.
            'arrivals' => $arrivals,
            'late_total_min' => $lateTotalMin,
            'late_stops' => $lateStops,
            'end_time' => $endTime,
            'return_to_depot' => $returnToDepot,
            'home_leg' => $homeLeg,
            'traffic' => [
                'used' => $forecast !== null && $forecast['source'] === 'tomtom',
                'provider' => $forecast === null ? null : $forecast['source'],
                // V1.1.1 C6 : contrat public stable, « tomtom » ou « osrm » (le détail reste provider).
                'source' => $forecast === null ? null : ($forecast['source'] === 'tomtom' ? 'tomtom' : 'osrm'),
                'delayS' => $forecast === null ? 0 : (int) round($forecast['trafficDelayS']),
                'reason' => $forecast['reason'] ?? null,
            ],
            'prediction' => $forecast,
            // Matrice complète (indice 0 = dépôt, puis arrêts dans l'ordre d'entrée) : le téléphone
            // recalcule localement durées et heures quand le livreur réorganise la tournée.
            'matrix' => [
                'ids' => array_merge(['depot'], array_map(static fn (array $stop): string => $stop['id'], $stops)),
                'durations' => $this->roundMatrix($matrix['durations']),
                'distances' => $this->roundMatrix($matrix['distances']),
            ],
            'osrm_calls' => $osrmCalls,
            'matrix_source' => $matrixSource,
            'leg_geometry_source' => $geometrySource ?? 'endpoints',
            'geometry_approximate' => $geometryApproximate,
            'crossings' => $legibility->crossings($points, $order, $returnToDepot),
        ];
    }

    /**
     * Trois ordres candidats sous créneaux (ou chemin ouvert), par coût croissant.
     * Sans heure de départ, la matrice brute arbitre et aucun ordre n'est refusé.
     *
     * @return list<array{order: list<int>, cost: float, lateS: float, endS: float}>
     */
    private function plan(array $matrix, array $windows, array $serviceS, ?DateTimeImmutable $depart, array $legFactors): array
    {
        $stopCount = count($matrix['durations']) - 1;
        if ($depart === null) {
            $order = range(0, $stopCount - 1);
            $cost = $this->sequenceTotal($matrix['durations'], $order, true);

            return [['order' => $order, 'cost' => $cost, 'lateS' => 0.0, 'endS' => $cost]];
        }

        return (new TimeWindowPlanner($matrix['durations'], $windows, $serviceS, $depart, $legFactors))->bestOrders();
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
        bool $live,
        bool $returnToDepot = true,
        array $windows = [],
        bool $windowed = false
    ): array {
        $ordered = array_map(static fn (int $index): array => $stops[$index], $order);
        $points = $returnToDepot ? array_merge([$depot], $ordered, [$depot]) : array_merge([$depot], $ordered);
        $durations = array_map(
            static fn (int $index): int => max(0, (int) ($serviceS[$index] ?? 1200)),
            $order
        );
        // Créneaux réordonnés comme les arrêts : PredictionService les lit par
        // position dans la tournée, jamais dans l'ordre d'entrée.
        $orderedWindows = array_map(
            static fn (int $index): array => $windows[$index] ?? ['start' => null, 'end' => null],
            $order
        );

        // Chemin ouvert : le service du dernier arrêt est compté après son arrivée.
        return $this->prediction->predict(
            $points,
            $departAt,
            $durations,
            $legFactors,
            $live,
            $orderedWindows,
            !$returnToDepot
        );
    }

    /**
     * Détail d'arrivée par arrêt : prévision réelle (TomTom) puis créneau appliqué.
     *
     * @param array<string, mixed> $forecast
     * @return list<array{id: string, arrival: string, wait_min: int, late_min: int, window_ok: bool}>
     */
    private function arrivalDetail(array $forecast, array $order, array $windows, array $orderedStops): array
    {
        $detail = [];
        // Recette M4d : l'attente/retard vient de la prévision (créneaux déjà
        // alignés sur l'ordre par predictCandidate) ; le tronçon « arriveAt »
        // porte l'arrivée APRÈS attente, le recalcul local ne peut pas la retrouver.
        $prevus = is_array($forecast['arrivals'] ?? null) ? array_values($forecast['arrivals']) : [];
        foreach ($orderedStops as $index => $stop) {
            $window = $windows[$order[$index]] ?? null;
            $reach = $forecast['legs'][$index]['arriveAt'] ?? null;
            if ($reach === null) {
                continue;
            }
            $reachTime = new DateTimeImmutable($reach);
            $wait = 0.0;
            $late = 0.0;
            if ($window !== null) {
                $start = $this->limit($window['start'] ?? null, $reachTime);
                if ($start !== null && $reachTime < $start) {
                    $wait = $start->getTimestamp() - $reachTime->getTimestamp();
                    $reachTime = $start;
                }
                $end = $this->limit($window['end'] ?? null, $reachTime);
                if ($end !== null && $reachTime > $end) {
                    $late = $reachTime->getTimestamp() - $end->getTimestamp();
                }
            }
            $prevu = $prevus[$index] ?? null;
            $detail[] = [
                'id' => $stop['id'],
                'arrival' => $reachTime->format(DATE_ATOM),
                'wait_min' => is_array($prevu) && isset($prevu['wait_min']) ? (int) $prevu['wait_min'] : (int) round($wait / 60),
                'late_min' => is_array($prevu) && isset($prevu['late_min']) ? (int) $prevu['late_min'] : (int) round($late / 60),
                'window_ok' => is_array($prevu) && isset($prevu['window_ok']) ? (bool) $prevu['window_ok'] : ($late === 0.0),
            ];
        }

        return $detail;
    }

    /** Détail d'arrivée d'après la simulation (sans prévision). */
    private function simArrivalDetail(array $sim, array $orderedStops, ?DateTimeImmutable $depart): array
    {
        $detail = [];
        foreach ($orderedStops as $index => $stop) {
            $detail[] = [
                'id' => $stop['id'],
                'arrival' => $depart !== null
                    ? $depart->modify(sprintf('+%d seconds', (int) ceil($sim['arrivalS'][$index])))->format(DATE_ATOM)
                    : null,
                'wait_min' => (int) round($sim['waitS'][$index] / 60),
                'late_min' => (int) round($sim['lateS'][$index] / 60),
                'window_ok' => $sim['windowOk'][$index],
            ];
        }

        return $detail;
    }

    /**
     * Trajet vers le domicile depuis la fin de tournée : toujours calculé à part,
     * hors optimisation et hors totaux ; le domicile n'est ni enregistré ni journalisé.
     *
     * @param list<array{label: string, lat: float, lng: float}> $routePoints
     * @param array{lat: float, lng: float} $home
     */
    private function homeLeg(array $routePoints, array $home, string $endTime, array $legFactors): array
    {
        // Fin de tournée = retour au dépôt (dernier point) ou dernier arrêt (dernier point).
        $end = $routePoints[count($routePoints) - 1];
        $route = $this->provider->route([['lat' => $end['lat'], 'lng' => $end['lng']], ['lat' => $home['lat'], 'lng' => $home['lng']]]);
        $time = new DateTimeImmutable($endTime);
        $bucket = ((int) $time->format('N') <= 5 ? 'weekday' : 'weekend') . '-' . $time->format('H:00');
        $factorValue = $legFactors[$bucket] ?? 1.0;
        $factor = is_numeric($factorValue) && (float) $factorValue > 0 && (float) $factorValue < 4 ? (float) $factorValue : 1.0;
        $durationS = max(0.0, (float) $route['duration'] * $factor);
        $arrival = $time->modify(sprintf('+%d seconds', (int) ceil($durationS)));

        return [
            'duration_min' => (int) round($durationS / 60),
            'distance_km' => round((float) $route['distance'] / 1000, 1),
            'arrival' => $arrival->format(DATE_ATOM),
        ];
    }

    /** Créneau limité converti en DateTimeImmutable le jour du passage. */
    private function limit(?string $time, DateTimeImmutable $reference): ?DateTimeImmutable
    {
        if ($time === null || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            return null;
        }
        [$hour, $minute] = array_map('intval', explode(':', $time));

        return $reference->setTime($hour, $minute);
    }

    /** Vrai si au moins un arrêt porte une contrainte horaire réelle. */
    private function hasConstraint(array $windows): bool
    {
        foreach ($windows as $window) {
            if (($window['start'] ?? null) !== null || ($window['end'] ?? null) !== null) {
                return true;
            }
        }

        return false;
    }

    /**
     * Durée et distance de chaque tronçon, dans l'ordre de la séquence.
     *
     * @param list<string> $sequence
     * @param list<int> $order
     * @return list<array{from: string, to: string, duration_s: float, distance_m: float, geometry: list<array{0: float, 1: float}>}>
     */
    private function buildLegs(array $matrix, array $sequence, array $order, bool $returnToDepot = true): array
    {
        $pointIndexes = array_merge([0], array_map(static fn (int $index): int => $index + 1, $order));
        if ($returnToDepot) {
            $pointIndexes[] = 0;
        }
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

    /**
     * Somme d'une matrice le long de dépôt → arrêts (ordre donné) → dépôt.
     *
     * @param list<list<float|int|null>> $values
     * @param list<int> $order
     */
    private function sequenceTotal(array $values, array $order, bool $returnToDepot = true): float
    {
        $indexes = array_merge([0], array_map(static fn (int $index): int => $index + 1, $order));
        if ($returnToDepot) {
            $indexes[] = 0;
        }
        $total = 0.0;
        for ($position = 0; $position < count($indexes) - 1; $position++) {
            $total += (float) $values[$indexes[$position]][$indexes[$position + 1]];
        }

        return $total;
    }

    /**
     * @param list<list<float|int|null>> $values
     * @return list<list<int>>
     */
    private function roundMatrix(array $values): array
    {
        return array_map(
            static fn (array $row): array => array_map(static fn ($value): int => (int) round((float) $value), array_values($row)),
            array_values($values)
        );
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

    /** Matrice de secours estimée localement (Haversine × 1,35 à 45 km/h) si OSRM est injoignable. */
    private function localMatrix(array $points): array
    {
        $n = count($points);
        $distances = [];
        $durations = [];
        for ($i = 0; $i < $n; $i++) {
            $distances[$i] = [];
            $durations[$i] = [];
            for ($j = 0; $j < $n; $j++) {
                if ($i === $j) {
                    $distances[$i][$j] = 0.0;
                    $durations[$i][$j] = 0.0;
                    continue;
                }
                $d = $this->haversineM(
                    (float) $points[$i]['lat'],
                    (float) $points[$i]['lng'],
                    (float) $points[$j]['lat'],
                    (float) $points[$j]['lng']
                ) * 1.35;
                $distances[$i][$j] = $d;
                $durations[$i][$j] = $d / 12.5; // ~45 km/h en moyenne
            }
        }

        return ['distances' => $distances, 'durations' => $durations];
    }

    private function haversineM(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $r = 6371000.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;

        return $r * 2 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a)));
    }
}
