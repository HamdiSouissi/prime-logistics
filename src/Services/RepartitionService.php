<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use DateTimeZone;
use PrimeLogistics\Support\CouleursTournees;
use InvalidArgumentException;
use RuntimeException;

/**
 * V1.3.1 — Moteur de répartition automatique de points sur plusieurs tournées.
 *
 * Construit plusieurs découpages de départ (groupes compacts équilibrés par k-médoïdes,
 * secteurs angulaires autour du dépôt), améliore chacun par recherche locale sur le vrai
 * coût (déplacements, échanges, échanges de fins de tournées) dans un budget de 4 s, ordonne
 * chaque tournée avec les solveurs existants (TspSolver / TimeWindowPlanner), puis estime les heures de passage
 * via TomTom (ou coefficients horaires sur la matrice OSRM en secours).
 */
final class RepartitionService
{
    public const MAX_POINTS = 99;
    public const MIN_CHAUFFEURS = 1;
    public const MAX_CHAUFFEURS = 10;
    public const MIN_DUREE_MAX = 120;
    public const MAX_DUREE_MAX = 720;
    public const DEFAULT_DUREE_MAX = 420;
    public const DEFAULT_HEURE_DEPART = '05:30';
    /** Chargement du camion au dépôt avant le départ (minutes), compté dans la durée de la tournée. */
    public const DEFAULT_CHARGEMENT = 30;
    public const MAX_CHARGEMENT = 120;

    private const LOCAL_SEARCH_MAX_S = 4.0;
    private const NEIGHBORS_LIMIT = 10;
    private const ANGLES_COUNT = 12;
    /** Poids de la compacité des zones (tournées qui ne se chevauchent pas) dans le score. */
    private const COMPACITE_POIDS = 0.5;
    /** Poids de l'équilibre des charges : écarts à la durée moyenne, au carré. */
    private const EQUILIBRE_POIDS = 2.0;

    /** @var list<string> */
    public const COULEURS = CouleursTournees::PALETTE;

    /** @var array<string, float> */
    private const DEFAULT_COEFFICIENTS = [
        '00:00' => 1.00,
        '06:30' => 1.15,
        '07:00' => 1.45,
        '09:30' => 1.20,
        '16:00' => 1.45,
        '19:30' => 1.05,
    ];

    /** @param array<string, mixed> $predictionConfig Section `prediction` de la configuration.
     * @param array<string, mixed> $tuning Section `optimizer` de la configuration. */
    public function __construct(
        private readonly OsrmClient $osrm,
        private readonly TomTomClient $tomtom,
        private readonly TspSolver $tsp,
        private readonly array $predictionConfig = [],
        private readonly string $timezone = 'Europe/Paris',
        private readonly array $tuning = []
    ) {
    }

    /** Chargement au dépôt de la requête en cours (minutes). */
    private int $chargementMin = self::DEFAULT_CHARGEMENT;

    /** Fixe le temps de chargement, borné et toujours inférieur à la durée maximale. */
    private function definirChargement(int $chargementMin, int $dureeMaxMin): void
    {
        if ($chargementMin < 0 || $chargementMin > self::MAX_CHARGEMENT || $chargementMin >= $dureeMaxMin) {
            throw new InvalidArgumentException('Le temps de chargement doit être compris entre 0 et 2 h, et inférieur à la durée maximale.');
        }
        $this->chargementMin = $chargementMin;
    }

    /** Extrait jusqu'à deux initiales en majuscules depuis un nom complet. */
    public static function initiales(string $nom): string
    {
        $mots = preg_split('/\s+/u', trim($nom), -1, PREG_SPLIT_NO_EMPTY);
        if ($mots === false || $mots === []) {
            return '?';
        }
        $out = '';
        foreach ($mots as $mot) {
            $out .= mb_strtoupper(mb_substr($mot, 0, 1));
            if (mb_strlen($out) >= 2) {
                break;
            }
        }

        return $out !== '' ? $out : '?';
    }

    /**
     * Calcule une répartition complète à partir des points et chauffeurs sélectionnés.
     *
     * @param array{lat: float, lng: float} $depot
     * @param list<array<string, mixed>> $points
     * @param list<array<string, mixed>> $chauffeurs
     * @param array<string, mixed> $entreprise
     * @return array<string, mixed>
     */
    public function calculer(
        array $depot,
        array $points,
        array $chauffeurs,
        array $entreprise,
        string $date,
        string $heureDepart = self::DEFAULT_HEURE_DEPART,
        int $dureeMaxMin = self::DEFAULT_DUREE_MAX,
        int $chargementMin = self::DEFAULT_CHARGEMENT
    ): array {
        $this->validerEntrees($depot, $points, $chauffeurs, $date, $heureDepart, $dureeMaxMin);
        $this->definirChargement($chargementMin, $dureeMaxMin);
        // Le chargement est le même pour chaque tournée : on optimise sur le temps restant.
        $maxTrajetMin = $dureeMaxMin - $this->chargementMin;

        $points = array_values($points);
        $chauffeurs = array_values($chauffeurs);
        $nbPoints = count($points);
        $nbChauffeurs = count($chauffeurs);

        // 1. Matrice OSRM unique (dépôt en 0, points en 1..P), mise en cache dans cette requête.
        $matrix = $this->calculerMatrice($depot, $points);
        $durations = $matrix['durations'];
        $distances = $matrix['distances'];

        $serviceMin = [];
        $serviceS = [];
        $pointsTropLoin = [];
        foreach ($points as $i => $point) {
            $dureeArret = $this->dureeArretMinutes($point, $entreprise);
            $serviceMin[$i] = $dureeArret;
            $serviceS[$i] = $dureeArret * 60;

            $allerRetourMin = ($durations[0][$i + 1] + $durations[$i + 1][0]) / 60.0;
            $seulMin = (int) round($allerRetourMin + $dureeArret);
            if ($seulMin + $this->chargementMin > $dureeMaxMin) {
                $pointsTropLoin[] = [
                    'point_id' => (string) $point['id'],
                    'nom' => (string) $point['nom'],
                    'duree_seul_min' => $seulMin + $this->chargementMin,
                ];
            }
        }

        // Cas trivial : 1 seul chauffeur → pas de découpage, ordre complet direct.
        if ($nbChauffeurs === 1) {
            $ordre = $this->ordonnerSecteurComplet(
                range(0, $nbPoints - 1),
                $points,
                $durations,
                $distances,
                $serviceS,
                $date,
                $heureDepart,
                $depot
            );
            return $this->assemblerSortie(
                [$ordre],
                $depot,
                $points,
                $chauffeurs,
                $durations,
                $distances,
                $serviceMin,
                $pointsTropLoin,
                $date,
                $heureDepart,
                $dureeMaxMin,
                [0]
            );
        }

        // 2-4. Plusieurs constructions de départ (groupes compacts équilibrés + secteurs angulaires),
        //      chacune améliorée par une recherche locale sur le vrai coût des tournées ;
        //      on garde la meilleure. Budget total : LOCAL_SEARCH_MAX_S.
        $voisins = $this->calculerPlusProchesVoisins($nbPoints, $durations);
        $sym = $this->matriceSymetrique($nbPoints, $durations);
        $constructions = $this->constructionsInitiales($depot, $points, $durations, $sym, $serviceS, $nbChauffeurs);
        $globalDeadlineNs = hrtime(true) + (int) (self::LOCAL_SEARCH_MAX_S * 1_000_000_000);
        $bestAffectation = null;
        $bestScore = INF;
        $nbConstructions = count($constructions);

        foreach ($constructions as $k => $groupes) {
            $restantNs = $globalDeadlineNs - hrtime(true);
            if ($restantNs <= 0 && $bestAffectation !== null) {
                break;
            }
            $deadlineNs = hrtime(true) + max(0, intdiv(max(0, $restantNs), max(1, $nbConstructions - $k)));

            $tourneesOrd = [];
            foreach ($groupes as $groupe) {
                $tourneesOrd[] = $this->ordreRapide($groupe, $durations);
            }
            $tourneesOrd = $this->rechercheLocale($tourneesOrd, $durations, $sym, $serviceS, $voisins, $maxTrajetMin, $deadlineNs);

            $score = $this->scoreCompact($tourneesOrd, $durations, $sym, $serviceS, $maxTrajetMin);
            if ($score < $bestScore - 1e-6) {
                $bestScore = $score;
                $bestAffectation = $tourneesOrd;
            }
        }

        // 5. Ordre final de chaque tournée : algorithme complet existant (créneaux compris) ;
        //    sans créneau, on garde le meilleur des deux ordres (complet ou recherche locale).
        $ordresFinaux = [];
        foreach ($bestAffectation ?? array_fill(0, $nbChauffeurs, []) as $secteur) {
            $complet = $this->ordonnerSecteurComplet(
                $secteur,
                $points,
                $durations,
                $distances,
                $serviceS,
                $date,
                $heureDepart,
                $depot
            );
            if (!$this->aDesCreneaux($secteur, $points)
                && $this->coutOrdonnancement($secteur, $durations, $distances)
                    < $this->coutOrdonnancement($complet, $durations, $distances) - 1e-6) {
                $complet = array_values($secteur);
            }
            $ordresFinaux[] = $complet;
        }

        $indicesTomTom = array_keys($ordresFinaux);

        return $this->assemblerSortie(
            $ordresFinaux,
            $depot,
            $points,
            $chauffeurs,
            $durations,
            $distances,
            $serviceMin,
            $pointsTropLoin,
            $date,
            $heureDepart,
            $dureeMaxMin,
            $indicesTomTom
        );
    }

    /**
     * Recalcule l'ordre, les durées, le niveau et la fin prévue d'une répartition existante
     * sans redistribuer les points entre chauffeurs. TomTom n'est appelé que pour `$modifiees`.
     *
     * @param array{lat: float, lng: float} $depot
     * @param list<array{chauffeur_id: string, point_ids: list<string>}> $tourneesInput
     * @param array<string, array<string, mixed>> $pointsById
     * @param array<string, array<string, mixed>> $chauffeursById
     * @param array<string, mixed> $entreprise
     * @param list<int> $modifiees
     * @return array<string, mixed>
     */
    public function evaluer(
        array $depot,
        array $tourneesInput,
        array $pointsById,
        array $chauffeursById,
        array $entreprise,
        string $date,
        string $heureDepart,
        int $dureeMaxMin,
        array $modifiees,
        int $chargementMin = self::DEFAULT_CHARGEMENT
    ): array {
        $this->validerDateHeureDuree($depot, $date, $heureDepart, $dureeMaxMin);
        $this->definirChargement($chargementMin, $dureeMaxMin);

        $nbChauffeurs = count($tourneesInput);
        if ($nbChauffeurs < self::MIN_CHAUFFEURS || $nbChauffeurs > self::MAX_CHAUFFEURS) {
            throw new InvalidArgumentException('Sélectionnez entre 1 et 10 chauffeurs.');
        }

        $points = [];
        $indexParPointId = [];
        $chauffeurs = [];
        $secteurs = [];

        foreach ($tourneesInput as $tIdx => $item) {
            $chauffeurId = (string) ($item['chauffeur_id'] ?? '');
            if (!isset($chauffeursById[$chauffeurId])) {
                throw new InvalidArgumentException('Chauffeur introuvable dans cette entreprise.');
            }
            $chauffeurs[$tIdx] = $chauffeursById[$chauffeurId];
            $secteur = [];
            foreach (is_array($item['point_ids'] ?? null) ? $item['point_ids'] : [] as $pid) {
                $pidStr = (string) $pid;
                if (!isset($pointsById[$pidStr])) {
                    throw new InvalidArgumentException('Un point sélectionné est introuvable.');
                }
                if (!isset($indexParPointId[$pidStr])) {
                    $indexParPointId[$pidStr] = count($points);
                    $points[] = $pointsById[$pidStr];
                }
                $secteur[] = $indexParPointId[$pidStr];
            }
            $secteurs[$tIdx] = array_values(array_unique($secteur));
        }

        if (count($points) > self::MAX_POINTS) {
            throw new InvalidArgumentException('99 points maximum par répartition.');
        }

        if ($points === []) {
            return $this->assemblerSortie(
                $secteurs,
                $depot,
                [],
                $chauffeurs,
                [[0.0]],
                [[0.0]],
                [],
                [],
                $date,
                $heureDepart,
                $dureeMaxMin,
                []
            );
        }

        $matrix = $this->calculerMatrice($depot, $points);
        $durations = $matrix['durations'];
        $distances = $matrix['distances'];

        $serviceMin = [];
        $serviceS = [];
        $pointsTropLoin = [];
        foreach ($points as $i => $point) {
            $dureeArret = $this->dureeArretMinutes($point, $entreprise);
            $serviceMin[$i] = $dureeArret;
            $serviceS[$i] = $dureeArret * 60;
            $seulMin = (int) round(($durations[0][$i + 1] + $durations[$i + 1][0]) / 60.0 + $dureeArret);
            if ($seulMin + $this->chargementMin > $dureeMaxMin) {
                $pointsTropLoin[] = [
                    'point_id' => (string) $point['id'],
                    'nom' => (string) $point['nom'],
                    'duree_seul_min' => $seulMin + $this->chargementMin,
                ];
            }
        }

        $ordresFinaux = [];
        foreach ($secteurs as $secteur) {
            $ordresFinaux[] = $this->ordonnerSecteurComplet(
                $secteur,
                $points,
                $durations,
                $distances,
                $serviceS,
                $date,
                $heureDepart,
                $depot
            );
        }

        $modifieesSet = [];
        foreach ($modifiees as $idx) {
            if (is_int($idx) || is_numeric($idx)) {
                $i = (int) $idx;
                if ($i >= 0 && $i < $nbChauffeurs) {
                    $modifieesSet[] = $i;
                }
            }
        }

        return $this->assemblerSortie(
            $ordresFinaux,
            $depot,
            $points,
            $chauffeurs,
            $durations,
            $distances,
            $serviceMin,
            $pointsTropLoin,
            $date,
            $heureDepart,
            $dureeMaxMin,
            array_values(array_unique($modifieesSet))
        );
    }

    /** @param list<array<string, mixed>> $points @param list<array<string, mixed>> $chauffeurs */
    private function validerEntrees(
        array $depot,
        array $points,
        array $chauffeurs,
        string $date,
        string $heureDepart,
        int $dureeMaxMin
    ): void {
        $this->validerDateHeureDuree($depot, $date, $heureDepart, $dureeMaxMin);

        $nbPoints = count($points);
        if ($nbPoints < 1 || $nbPoints > self::MAX_POINTS) {
            throw new InvalidArgumentException('Sélectionnez entre 1 et 99 points.');
        }

        $nbChauffeurs = count($chauffeurs);
        if ($nbChauffeurs < self::MIN_CHAUFFEURS || $nbChauffeurs > self::MAX_CHAUFFEURS) {
            throw new InvalidArgumentException('Sélectionnez entre 1 et 10 chauffeurs.');
        }
    }

    private function validerDateHeureDuree(array $depot, string $date, string $heureDepart, int $dureeMaxMin): void
    {
        if (!isset($depot['lat'], $depot['lng']) || !is_numeric($depot['lat']) || !is_numeric($depot['lng'])) {
            throw new InvalidArgumentException('Configurez d’abord l’adresse du dépôt dans les réglages.');
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
            throw new InvalidArgumentException('Date invalide (AAAA-MM-JJ attendu).');
        }
        $dt = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        if ($dt === false || $dt->format('Y-m-d') !== $date) {
            throw new InvalidArgumentException('Date invalide.');
        }
        if (preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $heureDepart) !== 1) {
            throw new InvalidArgumentException('Heure de départ invalide (HH:MM attendu).');
        }
        if ($dureeMaxMin < self::MIN_DUREE_MAX || $dureeMaxMin > self::MAX_DUREE_MAX) {
            throw new InvalidArgumentException('La durée maximale doit être comprise entre 2 h et 12 h.');
        }
    }

    /**
     * @param array{lat: float, lng: float} $depot
     * @param list<array<string, mixed>> $points
     * @return array{durations: list<list<float>>, distances: list<list<float>>}
     */
    private function calculerMatrice(array $depot, array $points): array
    {
        $coords = [['lat' => (float) $depot['lat'], 'lng' => (float) $depot['lng']]];
        foreach ($points as $point) {
            $coords[] = ['lat' => (float) $point['lat'], 'lng' => (float) $point['lng']];
        }
        $raw = $this->osrm->matrix($coords);
        $size = count($coords);
        $durations = $raw['durations'];
        $distances = $raw['distances'];

        for ($i = 1; $i < $size; $i++) {
            if (($durations[0][$i] ?? null) === null || ($durations[$i][0] ?? null) === null) {
                $nom = (string) ($points[$i - 1]['nom'] ?? ('Point #' . $i));
                throw new InvalidArgumentException('Un point est injoignable par la route : ' . $nom . '.');
            }
        }

        // Remplace d'éventuelles cases nulles inter-points par le transit via le dépôt.
        $cleanDur = [];
        $cleanDist = [];
        for ($r = 0; $r < $size; $r++) {
            $cleanDur[$r] = [];
            $cleanDist[$r] = [];
            for ($c = 0; $c < $size; $c++) {
                if ($r === $c) {
                    $cleanDur[$r][$c] = 0.0;
                    $cleanDist[$r][$c] = 0.0;
                    continue;
                }
                $d = $durations[$r][$c] ?? null;
                $m = $distances[$r][$c] ?? null;
                $cleanDur[$r][$c] = $d !== null ? (float) $d : ((float) $durations[$r][0] + (float) $durations[0][$c]);
                $cleanDist[$r][$c] = $m !== null ? (float) $m : ((float) ($distances[$r][0] ?? 0) + (float) ($distances[0][$c] ?? 0));
            }
        }

        return ['durations' => $cleanDur, 'distances' => $cleanDist];
    }

    private function dureeArretMinutes(array $point, array $entreprise): int
    {
        $apprise = $point['duree_apprise_min'] ?? null;
        if ($apprise !== null && (int) $apprise > 0) {
            return (int) $apprise;
        }
        if (($point['type'] ?? 'magasin') === 'boutique') {
            return max(1, (int) ($entreprise['duree_boutique_min'] ?? 5));
        }

        return max(1, (int) ($entreprise['duree_magasin_min'] ?? 20));
    }

    /**
     * Pour chaque point 0..P-1, liste des 8 plus proches voisins (tri déterministe).
     *
     * @param list<list<float>> $durations
     * @return list<list<int>>
     */
    private function calculerPlusProchesVoisins(int $nbPoints, array $durations): array
    {
        $voisins = [];
        for ($i = 0; $i < $nbPoints; $i++) {
            $autres = [];
            for ($j = 0; $j < $nbPoints; $j++) {
                if ($i !== $j) {
                    $autres[] = $j;
                }
            }
            usort($autres, static function (int $a, int $b) use ($i, $durations): int {
                $ca = $durations[$i + 1][$a + 1] + $durations[$a + 1][$i + 1];
                $cb = $durations[$i + 1][$b + 1] + $durations[$b + 1][$i + 1];

                return $ca <=> $cb ?: $a <=> $b;
            });
            $voisins[$i] = array_slice($autres, 0, self::NEIGHBORS_LIMIT);
        }

        return $voisins;
    }

    /**
     * Découpe les points triés par angle décalé en N secteurs consécutifs de charge équilibrée.
     *
     * @param list<float> $angles
     * @param list<float> $charges
     * @param list<array<string, mixed>> $points
     * @return list<list<int>>
     */
    private function decouperSecteurs(
        int $nbPoints,
        int $nbChauffeurs,
        array $angles,
        array $charges,
        array $points,
        float $offset
    ): array {
        $indices = range(0, $nbPoints - 1);
        usort($indices, static function (int $a, int $b) use ($angles, $points, $offset): int {
            $aa = fmod($angles[$a] - $offset + 2.0 * M_PI, 2.0 * M_PI);
            $ab = fmod($angles[$b] - $offset + 2.0 * M_PI, 2.0 * M_PI);

            return $aa <=> $ab ?: strcmp((string) $points[$a]['id'], (string) $points[$b]['id']);
        });

        $secteurs = array_fill(0, $nbChauffeurs, []);
        $chargeTotale = array_sum($charges);
        $cibleParSecteur = $chargeTotale / (float) $nbChauffeurs;

        $curseur = 0;
        for ($s = 0; $s < $nbChauffeurs; $s++) {
            $restantsSecteurs = $nbChauffeurs - $s;
            if ($s === $nbChauffeurs - 1) {
                $secteurs[$s] = array_slice($indices, $curseur);
                break;
            }
            $chargeSecteur = 0.0;
            while ($curseur < $nbPoints) {
                $restantsPoints = $nbPoints - $curseur;
                // Réserve au moins 1 point pour chaque secteur suivant si assez de points.
                if ($restantsPoints <= $restantsSecteurs - 1) {
                    break;
                }
                $pt = $indices[$curseur];
                $nouvelleCharge = $chargeSecteur + $charges[$pt];
                if ($secteurs[$s] !== [] && $nouvelleCharge > $cibleParSecteur) {
                    // Choisit si on garde ou coupe selon l'écart à la cible.
                    $ecartSans = abs($cibleParSecteur - $chargeSecteur);
                    $ecartAvec = abs($nouvelleCharge - $cibleParSecteur);
                    if ($ecartSans <= $ecartAvec) {
                        break;
                    }
                }
                $secteurs[$s][] = $pt;
                $chargeSecteur = $nouvelleCharge;
                $curseur++;
            }
        }

        return $secteurs;
    }

    /**
     * Ordonne un secteur avec l'algorithme complet existant (créneaux si présents, sinon TspSolver).
     *
     * @param list<int> $secteur
     * @param list<array<string, mixed>> $points
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     * @param list<int> $serviceS
     * @return list<int>
     */
    /**
     * @param list<int> $secteur
     * @param list<array<string, mixed>> $points
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     * @param list<int> $serviceS
     * @param array{lat: float, lng: float} $depot
     * @return list<int>
     */
    private function ordonnerSecteurComplet(
        array $secteur,
        array $points,
        array $durations,
        array $distances,
        array $serviceS,
        string $date,
        string $heureDepart,
        array $depot
    ): array {
        $count = count($secteur);
        if ($count <= 1) {
            return array_values($secteur);
        }

        $subDur = $this->sousMatrice($secteur, $durations);
        $subDist = $this->sousMatrice($secteur, $distances);

        $hasWindows = false;
        $windows = [];
        $subServiceS = [];
        foreach ($secteur as $ptIdx) {
            $start = $points[$ptIdx]['creneau_debut'] ?? null;
            $end = $points[$ptIdx]['creneau_fin'] ?? null;
            $startNorm = is_string($start) && $start !== '' ? substr($start, 0, 5) : null;
            $endNorm = is_string($end) && $end !== '' ? substr($end, 0, 5) : null;
            if ($startNorm !== null || $endNorm !== null) {
                $hasWindows = true;
            }
            $windows[] = ['start' => $startNorm, 'end' => $endNorm];
            $subServiceS[] = $serviceS[$ptIdx];
        }

        if ($hasWindows) {
            $departAt = new DateTimeImmutable($date . ' ' . $heureDepart . ':00', new DateTimeZone($this->timezone));
            $planner = new TimeWindowPlanner($subDur, $windows, $subServiceS, $departAt);
            $candidates = $planner->bestOrders();
            $localOrder = $candidates[0]['order'] ?? range(0, $count - 1);
        } else {
            $weight = (float) ($this->tuning['distance_weight_s_per_km'] ?? 30);
            $subCost = RouteCostMatrix::build($subDur, $subDist, $weight);
            $solved = $this->tsp->solve($subCost, $subDist);
            $subPoints = [$depot];
            foreach ($secteur as $ptIdx) {
                $subPoints[] = [
                    'lat' => (float) $points[$ptIdx]['lat'],
                    'lng' => (float) $points[$ptIdx]['lng'],
                ];
            }
            $legibility = new TourLegibility(
                (float) ($this->tuning['visual_tolerance_ratio'] ?? 0.015),
                (float) ($this->tuning['visual_tolerance_s'] ?? 60.0)
            );
            $localOrder = $legibility->clean($subPoints, $solved['order'], $subCost, true);
        }

        return array_values(array_map(static fn (int $pos): int => $secteur[$pos], $localOrder));
    }

    /**
     * @param list<int> $secteur
     * @param list<list<float>> $matrix
     * @return list<list<float>>
     */
    private function sousMatrice(array $secteur, array $matrix): array
    {
        $nodes = [0];
        foreach ($secteur as $ptIdx) {
            $nodes[] = $ptIdx + 1;
        }
        $sub = [];
        foreach ($nodes as $r) {
            $row = [];
            foreach ($nodes as $c) {
                $row[] = $matrix[$r][$c];
            }
            $sub[] = $row;
        }

        return $sub;
    }

    /** Matrice des durées point ↔ point rendue symétrique (moyenne aller / retour), en secondes. */
    private function matriceSymetrique(int $n, array $durations): array
    {
        $sym = [];
        for ($i = 0; $i < $n; $i++) {
            for ($j = 0; $j < $n; $j++) {
                $sym[$i][$j] = $i === $j ? 0.0 : ($durations[$i + 1][$j + 1] + $durations[$j + 1][$i + 1]) / 2.0;
            }
        }

        return $sym;
    }

    /** Somme des durées entre toutes les paires de points d'un groupe (secondes). */
    private function sommePaires(array $groupe, array $sym): float
    {
        $s = 0.0;
        $n = count($groupe);
        for ($x = 0; $x < $n; $x++) {
            for ($y = $x + 1; $y < $n; $y++) {
                $s += $sym[$groupe[$x]][$groupe[$y]];
            }
        }

        return $s;
    }

    /** Étalement d'une tournée (minutes) : somme des paires / nombre de points. */
    private function etalementMin(float $sommePaires, int $nb): float
    {
        return $nb > 0 ? $sommePaires / $nb / 60.0 : 0.0;
    }

    /** Score complet : score de durée + poids × étalement des zones. */
    private function scoreCompact(array $tournees, array $durations, array $sym, array $serviceS, int $dureeMaxMin): float
    {
        $etalement = 0.0;
        foreach ($tournees as $t) {
            $etalement += $this->etalementMin($this->sommePaires($t, $sym), count($t));
        }

        return $this->scoreGlobal($tournees, $durations, $serviceS, $dureeMaxMin) + self::COMPACITE_POIDS * $etalement;
    }

    /** Vrai si au moins un point du groupe a un créneau de livraison. */
    private function aDesCreneaux(array $secteur, array $points): bool
    {
        foreach ($secteur as $pt) {
            if (!empty($points[$pt]['creneau_debut']) || !empty($points[$pt]['creneau_fin'])) {
                return true;
            }
        }

        return false;
    }

    /**
     * Constructions de départ déterministes :
     * - groupes compacts équilibrés (k-médoïdes avec capacité, plusieurs graines « les plus éloignées ») ;
     * - secteurs angulaires autour du dépôt (12 angles), utiles quand le dépôt est au centre.
     *
     * @return list<list<list<int>>>
     */
    private function constructionsInitiales(array $depot, array $points, array $durations, array $sym, array $serviceS, int $nbChauffeurs): array
    {
        $n = count($points);

        // Charge d'un point : arrêt + trajet d'approche estimé (1,3 × plus proche voisin).
        $charges = [];
        for ($i = 0; $i < $n; $i++) {
            $nn = INF;
            for ($j = 0; $j < $n; $j++) {
                if ($j !== $i && $sym[$i][$j] < $nn) {
                    $nn = $sym[$i][$j];
                }
            }
            $charges[$i] = (float) $serviceS[$i] + 1.3 * ($nn === INF ? 0.0 : $nn);
        }

        $constructions = [];
        $vues = [];
        $ajouter = static function (array $groupes) use (&$constructions, &$vues): void {
            $cles = [];
            foreach ($groupes as $g) {
                $s = $g;
                sort($s);
                $cles[] = implode(',', $s);
            }
            sort($cles);
            $cle = implode('|', $cles);
            if (!isset($vues[$cle])) {
                $vues[$cle] = true;
                $constructions[] = $groupes;
            }
        };

        // Graines de départ variées : le point le plus loin du dépôt, le plus proche, puis
        // des points répartis autour du dépôt.
        $parDepot = range(0, $n - 1);
        usort($parDepot, static fn (int $a, int $b): int
            => ($durations[0][$a + 1] + $durations[$a + 1][0]) <=> ($durations[0][$b + 1] + $durations[$b + 1][0]) ?: $a <=> $b);
        $premieres = [$parDepot[$n - 1], $parDepot[0]];

        $cosLat = cos(deg2rad((float) $depot['lat']));
        $angles = [];
        for ($i = 0; $i < $n; $i++) {
            $a = atan2((float) $points[$i]['lat'] - (float) $depot['lat'], ((float) $points[$i]['lng'] - (float) $depot['lng']) * $cosLat);
            $angles[$i] = $a < 0.0 ? $a + 2.0 * M_PI : $a;
        }
        $parAngle = range(0, $n - 1);
        usort($parAngle, static fn (int $a, int $b): int => $angles[$a] <=> $angles[$b] ?: $a <=> $b);
        for ($k = 0; $k < 6; $k++) {
            $premieres[] = $parAngle[intdiv($k * $n, 6)];
        }
        $premieres = array_values(array_unique($premieres));

        foreach ($premieres as $premiere) {
            $graines = [$premiere];
            while (count($graines) < min($nbChauffeurs, $n)) {
                $meilleur = -1;
                $meilleureDist = -1.0;
                for ($i = 0; $i < $n; $i++) {
                    if (in_array($i, $graines, true)) {
                        continue;
                    }
                    $dmin = INF;
                    foreach ($graines as $g) {
                        $dmin = min($dmin, $sym[$i][$g]);
                    }
                    if ($dmin > $meilleureDist) {
                        $meilleureDist = $dmin;
                        $meilleur = $i;
                    }
                }
                $graines[] = $meilleur;
            }
            $ajouter($this->kMedoidesEquilibres($graines, $sym, $charges, $nbChauffeurs));
        }

        // Secteurs angulaires (ancienne méthode, gardée comme candidate).
        $chargesSecteurs = [];
        for ($i = 0; $i < $n; $i++) {
            $chargesSecteurs[$i] = (float) $serviceS[$i] + ($durations[0][$i + 1] + $durations[$i + 1][0]) / (float) $nbChauffeurs;
        }
        for ($a = 0; $a < self::ANGLES_COUNT; $a++) {
            $offset = ($a * 2.0 * M_PI) / (float) self::ANGLES_COUNT;
            $ajouter($this->decouperSecteurs($n, $nbChauffeurs, $angles, $chargesSecteurs, $points, $offset));
        }

        return $constructions;
    }

    /**
     * Groupes compacts de charge proche : affectation par regret avec capacité (+10 %),
     * puis recentrage des médoïdes, jusqu'à stabilité (12 itérations au plus).
     *
     * @param list<int> $graines
     * @return list<list<int>>
     */
    private function kMedoidesEquilibres(array $graines, array $sym, array $charges, int $nbChauffeurs): array
    {
        $n = count($charges);
        $k = count($graines);
        $capacite = array_sum($charges) / max(1, $nbChauffeurs) * 1.10;
        $medoides = array_values($graines);
        $groupes = array_fill(0, $nbChauffeurs, []);

        for ($iter = 0; $iter < 12; $iter++) {
            $ordre = [];
            $preferences = [];
            for ($i = 0; $i < $n; $i++) {
                $dist = [];
                foreach ($medoides as $c => $m) {
                    $dist[$c] = $sym[$i][$m];
                }
                asort($dist);
                $preferences[$i] = array_keys($dist);
                $vals = array_values($dist);
                $ordre[$i] = ($vals[1] ?? $vals[0]) - $vals[0];
            }
            $indices = range(0, $n - 1);
            usort($indices, static fn (int $a, int $b): int => $ordre[$b] <=> $ordre[$a] ?: $a <=> $b);

            $groupes = array_fill(0, $nbChauffeurs, []);
            $chargeGroupe = array_fill(0, $k, 0.0);
            foreach ($indices as $i) {
                $choisi = null;
                foreach ($preferences[$i] as $c) {
                    if ($chargeGroupe[$c] + $charges[$i] <= $capacite) {
                        $choisi = $c;
                        break;
                    }
                }
                if ($choisi === null) {
                    $choisi = array_keys($chargeGroupe, min($chargeGroupe))[0];
                }
                $groupes[$choisi][] = $i;
                $chargeGroupe[$choisi] += $charges[$i];
            }

            $nouveaux = $medoides;
            for ($c = 0; $c < $k; $c++) {
                $meilleur = $medoides[$c];
                $meilleurCout = INF;
                foreach ($groupes[$c] as $m) {
                    $cout = 0.0;
                    foreach ($groupes[$c] as $j) {
                        $cout += $sym[$m][$j];
                    }
                    if ($cout < $meilleurCout - 1e-9) {
                        $meilleurCout = $cout;
                        $meilleur = $m;
                    }
                }
                $nouveaux[$c] = $meilleur;
            }
            if ($nouveaux === $medoides) {
                break;
            }
            $medoides = $nouveaux;
        }

        foreach ($groupes as &$g) {
            sort($g);
        }
        unset($g);

        return $groupes;
    }

    /** Ordre rapide d'un groupe : plus proche voisin depuis le dépôt, puis 2-opt et déplacements. */
    private function ordreRapide(array $groupe, array $durations): array
    {
        $restants = array_values($groupe);
        $ordre = [];
        $courant = 0;
        while ($restants !== []) {
            $bestIdx = 0;
            $bestDur = INF;
            foreach ($restants as $idx => $pt) {
                if ($durations[$courant][$pt + 1] < $bestDur) {
                    $bestDur = $durations[$courant][$pt + 1];
                    $bestIdx = $idx;
                }
            }
            $courant = $restants[$bestIdx] + 1;
            $ordre[] = $restants[$bestIdx];
            array_splice($restants, $bestIdx, 1);
        }

        return $this->ameliorerOrdre($ordre, $durations);
    }

    /** Temps de conduite d'un ordre (secondes), départ et retour au dépôt. */
    private function conduiteS(array $ordre, array $durations): float
    {
        $total = 0.0;
        $courant = 0;
        foreach ($ordre as $pt) {
            $total += $durations[$courant][$pt + 1];
            $courant = $pt + 1;
        }

        return $total + $durations[$courant][0];
    }

    /** Amélioration d'un ordre : 2-opt puis déplacement de segments de 1 à 3 arrêts, jusqu'à stabilité. */
    private function ameliorerOrdre(array $ordre, array $durations): array
    {
        $n = count($ordre);
        if ($n <= 2) {
            return array_values($ordre);
        }
        $cout = $this->conduiteS($ordre, $durations);
        for ($passe = 0; $passe < 20; $passe++) {
            $ameliore = false;
            for ($i = 0; $i < $n - 1; $i++) {
                for ($j = $i + 1; $j < $n; $j++) {
                    $cand = $ordre;
                    array_splice($cand, $i, $j - $i + 1, array_reverse(array_slice($ordre, $i, $j - $i + 1)));
                    $c = $this->conduiteS($cand, $durations);
                    if ($c < $cout - 1e-6) {
                        $ordre = $cand;
                        $cout = $c;
                        $ameliore = true;
                    }
                }
            }
            for ($len = 1; $len <= 3 && $len < $n; $len++) {
                for ($i = 0; $i + $len <= $n; $i++) {
                    $segment = array_slice($ordre, $i, $len);
                    $reste = $ordre;
                    array_splice($reste, $i, $len);
                    for ($p = 0; $p <= count($reste); $p++) {
                        if ($p === $i) {
                            continue;
                        }
                        $cand = $reste;
                        array_splice($cand, $p, 0, $segment);
                        $c = $this->conduiteS($cand, $durations);
                        if ($c < $cout - 1e-6) {
                            $ordre = $cand;
                            $cout = $c;
                            $ameliore = true;
                            break 2;
                        }
                    }
                }
            }
            if (!$ameliore) {
                break;
            }
        }

        return array_values($ordre);
    }

    /** Meilleure position d'insertion de `$u` : [position, surcoût de conduite en secondes]. */
    private function meilleureInsertion(array $ordre, int $u, array $durations): array
    {
        $bestPos = 0;
        $bestDelta = INF;
        $n = count($ordre);
        for ($p = 0; $p <= $n; $p++) {
            $prev = $p === 0 ? 0 : $ordre[$p - 1] + 1;
            $next = $p === $n ? 0 : $ordre[$p] + 1;
            $delta = $durations[$prev][$u + 1] + $durations[$u + 1][$next] - $durations[$prev][$next];
            if ($delta < $bestDelta - 1e-9) {
                $bestDelta = $delta;
                $bestPos = $p;
            }
        }

        return [$bestPos, $bestDelta];
    }

    /**
     * Recherche locale entre tournées, sur le vrai coût (durées) :
     * déplacer un point, échanger deux points voisins, échanger les fins de deux tournées.
     * Chaque mouvement accepté réoptimise l'ordre des tournées touchées.
     *
     * @param list<list<int>> $tournees
     * @return list<list<int>>
     */
    private function rechercheLocale(array $tournees, array $durations, array $sym, array $serviceS, array $voisins, int $dureeMaxMin, int $deadlineNs): array
    {
        $nbT = count($tournees);
        $durees = [];
        $paires = [];
        foreach ($tournees as $t => $ordre) {
            $durees[$t] = $this->dureeTourneeMinutes($ordre, $durations, $serviceS);
            $paires[$t] = $this->sommePaires($ordre, $sym);
        }
        $poids = self::COMPACITE_POIDS;
        $noter = function (array $durees, array $paires, array $tailles) use ($dureeMaxMin, $poids): float {
            $etalement = 0.0;
            foreach ($paires as $t => $p) {
                $etalement += $this->etalementMin($p, $tailles[$t]);
            }

            return $this->scoreDepuisDurees($durees, $dureeMaxMin) + $poids * $etalement;
        };
        $tailles = static fn (array $tournees): array => array_map('count', $tournees);
        $lien = static function (int $u, array $groupe, ?int $sauf = null) use ($sym): float {
            $s = 0.0;
            foreach ($groupe as $j) {
                if ($j !== $u && $j !== $sauf) {
                    $s += $sym[$u][$j];
                }
            }

            return $s;
        };
        $score = $noter($durees, $paires, $tailles($tournees));
        // Une tournée par chauffeur : on ne vide jamais une tournée s'il y a assez de points.
        $garderNonVides = array_sum($tailles($tournees)) >= $nbT;

        $routeDe = static function (array $tournees): array {
            $r = [];
            foreach ($tournees as $t => $ordre) {
                foreach ($ordre as $pt) {
                    $r[$pt] = $t;
                }
            }

            return $r;
        };
        $appliquer = function (int $t, array $ordre) use (&$tournees, &$durees, &$paires, $durations, $sym, $serviceS): void {
            $tournees[$t] = $this->ameliorerOrdre($ordre, $durations);
            $durees[$t] = $this->dureeTourneeMinutes($tournees[$t], $durations, $serviceS);
            $paires[$t] = $this->sommePaires($tournees[$t], $sym);
        };
        $inserer = function (array $ordre, int $u) use ($durations): array {
            [$pos] = $this->meilleureInsertion($ordre, $u, $durations);
            array_splice($ordre, $pos, 0, [$u]);

            return $ordre;
        };

        for ($tour = 0; $tour < 50; $tour++) {
            $ameliore = false;
            $route = $routeDe($tournees);

            // 1. Déplacer un point vers une tournée voisine, ou l'échanger avec un voisin de cette tournée.
            foreach (array_keys($route) as $u) {
                if (hrtime(true) >= $deadlineNs) {
                    return $tournees;
                }
                $a = $route[$u];
                $peutVider = !$garderNonVides || count($tournees[$a]) > 1;
                $sansU = array_values(array_diff($tournees[$a], [$u]));
                $durSansU = $this->dureeTourneeMinutes($sansU, $durations, $serviceS);
                $lienUA = $lien($u, $tournees[$a]);
                $taillesBase = $tailles($tournees);

                $cibles = [];
                foreach ($voisins[$u] as $v) {
                    if (isset($route[$v]) && $route[$v] !== $a) {
                        $cibles[$route[$v]] = true;
                    }
                }
                for ($b = 0; $b < $nbT; $b++) {
                    if ($tournees[$b] === [] && $b !== $a) {
                        $cibles[$b] = true;
                    }
                }

                $meilleur = null;
                $meilleurScore = $score - 1e-6;
                foreach (array_keys($cibles) as $b) {
                    // Déplacement de u vers b (interdit s'il viderait la tournée a).
                    [, $delta] = $this->meilleureInsertion($tournees[$b], $u, $durations);
                    $d = $durees;
                    $p = $paires;
                    $tl = $taillesBase;
                    $d[$a] = $durSansU;
                    $d[$b] = $durees[$b] + ($delta + $serviceS[$u]) / 60.0;
                    $p[$a] = $paires[$a] - $lienUA;
                    $p[$b] = $paires[$b] + $lien($u, $tournees[$b]);
                    $tl[$a]--;
                    $tl[$b]++;
                    $s = $noter($d, $p, $tl);
                    if ($peutVider && $s < $meilleurScore) {
                        $meilleurScore = $s;
                        $meilleur = [$b, null];
                    }
                    // Échange de u avec un voisin v de la tournée b.
                    foreach ($voisins[$u] as $v) {
                        if (($route[$v] ?? -1) !== $b) {
                            continue;
                        }
                        $sansV = array_values(array_diff($tournees[$b], [$v]));
                        $nouvA = $inserer($sansU, $v);
                        $nouvB = $inserer($sansV, $u);
                        $d = $durees;
                        $p = $paires;
                        $d[$a] = $this->dureeTourneeMinutes($nouvA, $durations, $serviceS);
                        $d[$b] = $this->dureeTourneeMinutes($nouvB, $durations, $serviceS);
                        $p[$a] = $paires[$a] - $lienUA + $lien($v, $tournees[$a], $u);
                        $p[$b] = $paires[$b] - $lien($v, $tournees[$b]) + $lien($u, $tournees[$b], $v);
                        $s = $noter($d, $p, $taillesBase);
                        if ($s < $meilleurScore) {
                            $meilleurScore = $s;
                            $meilleur = [$b, $v];
                        }
                    }
                }

                if ($meilleur !== null) {
                    [$b, $v] = $meilleur;
                    if ($v === null) {
                        $appliquer($a, $sansU);
                        $appliquer($b, $inserer($tournees[$b], $u));
                    } else {
                        $nouvB = $inserer(array_values(array_diff($tournees[$b], [$v])), $u);
                        $appliquer($a, $inserer($sansU, $v));
                        $appliquer($b, $nouvB);
                    }
                    $score = $noter($durees, $paires, $tailles($tournees));
                    $route = $routeDe($tournees);
                    $ameliore = true;
                }
            }

            // 2. Échanger les fins de deux tournées (supprime les croisements entre tournées).
            for ($a = 0; $a < $nbT - 1; $a++) {
                for ($b = $a + 1; $b < $nbT; $b++) {
                    if (hrtime(true) >= $deadlineNs) {
                        return $tournees;
                    }
                    $A = $tournees[$a];
                    $B = $tournees[$b];
                    $meilleur = null;
                    $meilleurScore = $score - 1e-6;
                    for ($i = 0; $i <= count($A); $i++) {
                        for ($j = 0; $j <= count($B); $j++) {
                            if (($i === 0 && $j === 0) || ($i === count($A) && $j === count($B))) {
                                continue;
                            }
                            $nA = array_merge(array_slice($A, 0, $i), array_slice($B, $j));
                            $nB = array_merge(array_slice($B, 0, $j), array_slice($A, $i));
                            if ($garderNonVides && ($nA === [] || $nB === [])) {
                                continue;
                            }
                            $d = $durees;
                            $p = $paires;
                            $tl = $tailles($tournees);
                            $d[$a] = $this->dureeTourneeMinutes($nA, $durations, $serviceS);
                            $d[$b] = $this->dureeTourneeMinutes($nB, $durations, $serviceS);
                            $p[$a] = $this->sommePaires($nA, $sym);
                            $p[$b] = $this->sommePaires($nB, $sym);
                            $tl[$a] = count($nA);
                            $tl[$b] = count($nB);
                            $s = $noter($d, $p, $tl);
                            if ($s < $meilleurScore) {
                                $meilleurScore = $s;
                                $meilleur = [$nA, $nB];
                            }
                        }
                    }
                    if ($meilleur !== null) {
                        $appliquer($a, $meilleur[0]);
                        $appliquer($b, $meilleur[1]);
                        $score = $noter($durees, $paires, $tailles($tournees));
                        $ameliore = true;
                    }
                }
            }

            if (!$ameliore) {
                break;
            }
        }

        return $tournees;
    }

    /** @param list<int> $ordre @param list<list<float>> $durations @param list<list<float>> $distances */
    private function coutOrdonnancement(array $ordre, array $durations, array $distances): float
    {
        if ($ordre === []) {
            return 0.0;
        }
        $weight = (float) ($this->tuning['distance_weight_s_per_km'] ?? 30);
        $total = 0.0;
        $courant = 0;
        foreach ($ordre as $pt) {
            $next = $pt + 1;
            $total += (float) ($durations[$courant][$next] ?? 0.0)
                + ((float) ($distances[$courant][$next] ?? 0.0) / 1000.0) * $weight;
            $courant = $next;
        }
        $total += (float) ($durations[$courant][0] ?? 0.0)
            + ((float) ($distances[$courant][0] ?? 0.0) / 1000.0) * $weight;

        return $total;
    }

    /** @param list<int> $ordre @param list<list<float>> $durations @param list<int> $serviceS */
    private function dureeTourneeMinutes(array $ordre, array $durations, array $serviceS): float
    {
        if ($ordre === []) {
            return 0.0;
        }
        $totalS = 0.0;
        $courant = 0;
        foreach ($ordre as $pt) {
            $totalS += $durations[$courant][$pt + 1];
            $totalS += (float) $serviceS[$pt];
            $courant = $pt + 1;
        }
        $totalS += $durations[$courant][0];

        return $totalS / 60.0;
    }

    /** @param list<list<int>> $tournees */
    private function scoreGlobal(array $tournees, array $durations, array $serviceS, int $dureeMaxMin): float
    {
        $durees = [];
        foreach ($tournees as $t) {
            $durees[] = $this->dureeTourneeMinutes($t, $durations, $serviceS);
        }

        return $this->scoreDepuisDurees($durees, $dureeMaxMin);
    }

    /**
     * Score : somme des durées + 5 × minutes au-delà du maximum
     * + poids × somme des écarts à la durée moyenne au carré / durée moyenne
     * (une tournée 1 h 30 plus longue que la moyenne pèse bien plus que deux de 45 min).
     *
     * @param list<float> $dureesMin
     */
    private function scoreDepuisDurees(array $dureesMin, int $dureeMaxMin): float
    {
        if ($dureesMin === []) {
            return 0.0;
        }
        $somme = 0.0;
        $depassement = 0.0;
        foreach ($dureesMin as $d) {
            $somme += $d;
            if ($d > $dureeMaxMin) {
                $depassement += ($d - $dureeMaxMin);
            }
        }
        $moyenne = $somme / count($dureesMin);
        $ecarts = 0.0;
        foreach ($dureesMin as $d) {
            $ecarts += ($d - $moyenne) ** 2;
        }

        return $somme + 5.0 * $depassement + self::EQUILIBRE_POIDS * $ecarts / max(60.0, $moyenne);
    }

    /**
     * Assemble la réponse finale : estimation TomTom / OSRM+coefficients, niveaux et totaux.
     *
     * @param list<list<int>> $ordres
     * @param array{lat: float, lng: float} $depot
     * @param list<array<string, mixed>> $points
     * @param list<array<string, mixed>> $chauffeurs
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     * @param list<int> $serviceMin
     * @param list<array<string, mixed>> $pointsTropLoin
     * @param list<int> $indicesTomTom
     * @return array<string, mixed>
     */
    private function assemblerSortie(
        array $ordres,
        array $depot,
        array $points,
        array $chauffeurs,
        array $durations,
        array $distances,
        array $serviceMin,
        array $pointsTropLoin,
        string $date,
        string $heureDepart,
        int $dureeMaxMin,
        array $indicesTomTom
    ): array {
        $tz = new DateTimeZone($this->timezone);
        $departDt = new DateTimeImmutable($date . ' ' . $heureDepart . ':00', $tz);
        $debutHhMm = $departDt->modify('-' . $this->chargementMin . ' minutes')->format('H:i');
        $tomtomSet = array_flip($indicesTomTom);

        $tourneesOut = [];
        $totalPoints = 0;
        $totalDureeMin = 0;

        $couleursPrises = [];
        try {
            $stC = $this->pdo->prepare('SELECT couleur FROM tournees_types WHERE entreprise_id = ? AND couleur IS NOT NULL');
            $stC->execute([$this->entrepriseId]);
            $couleursPrises = array_values(array_filter(array_map('strval', $stC->fetchAll(\PDO::FETCH_COLUMN))));
        } catch (\Throwable) {
            // Migration 033 absente : unicité assurée dans la répartition courante.
        }

        foreach ($ordres as $idx => $ordre) {
            $ch = $chauffeurs[$idx];
            $couleur = CouleursTournees::prochaineCouleur($couleursPrises);
            $couleursPrises[] = $couleur;
            $chauffeurOut = [
                'id' => (string) $ch['id'],
                'nom' => (string) $ch['nom'],
                'initiales' => self::initiales((string) $ch['nom']),
            ];

            if ($ordre === []) {
                $tourneesOut[] = [
                    'chauffeur' => $chauffeurOut,
                    'couleur' => $couleur,
                    'arrets' => [],
                    'duree_min' => 0,
                    'conduite_min' => 0,
                    'sur_place_min' => 0,
                    'distance_km' => 0.0,
                    'chargement_min' => 0,
                    'debut' => $heureDepart,
                    'depart' => $heureDepart,
                    'fin_prevue' => $heureDepart,
                    'trafic' => false,
                    'niveau' => 'ok',
                    'depassement_min' => 0,
                    'creneaux_non_respectes' => 0,
                ];
                continue;
            }

            $routePoints = [['lat' => (float) $depot['lat'], 'lng' => (float) $depot['lng']]];
            $nodes = [0];
            foreach ($ordre as $ptIdx) {
                $routePoints[] = ['lat' => (float) $points[$ptIdx]['lat'], 'lng' => (float) $points[$ptIdx]['lng']];
                $nodes[] = $ptIdx + 1;
            }
            $routePoints[] = ['lat' => (float) $depot['lat'], 'lng' => (float) $depot['lng']];
            $nodes[] = 0;

            $nbTroncons = count($nodes) - 1;
            $legDurationsS = null;
            $distanceM = 0.0;
            for ($k = 0; $k < $nbTroncons; $k++) {
                $distanceM += $distances[$nodes[$k]][$nodes[$k + 1]];
            }

            $trafic = false;
            if (isset($tomtomSet[$idx])) {
                try {
                    $tt = $this->tomtom->route($routePoints, $departDt->format(DATE_ATOM));
                    $trafic = true;
                    $distanceM = (float) $tt['distanceM'];
                    $ttLegs = $tt['legs'];
                    if (count($ttLegs) === $nbTroncons) {
                        $legDurationsS = array_map(
                            static fn (array $leg): float => (float) ($leg['durationS'] ?? 0.0),
                            $ttLegs
                        );
                    } else {
                        // Échelle proportionnelle aux durées OSRM si TomTom agrège différemment.
                        $osrmSum = 0.0;
                        for ($k = 0; $k < $nbTroncons; $k++) {
                            $osrmSum += $durations[$nodes[$k]][$nodes[$k + 1]];
                        }
                        $ratio = $osrmSum > 0.0 ? ((float) $tt['durationS'] / $osrmSum) : 1.0;
                        $legDurationsS = [];
                        for ($k = 0; $k < $nbTroncons; $k++) {
                            $legDurationsS[] = $durations[$nodes[$k]][$nodes[$k + 1]] * $ratio;
                        }
                    }
                } catch (TrafficUnavailableException | RuntimeException) {
                    $trafic = false;
                    $legDurationsS = null;
                }
            }

            $courantDt = $departDt;
            $conduiteS = 0.0;
            $surPlaceMin = 0;
            $creneauxNonRespectes = 0;
            $arretsOut = [];

            foreach ($ordre as $k => $ptIdx) {
                $point = $points[$ptIdx];
                if ($legDurationsS !== null) {
                    $legS = $legDurationsS[$k];
                } else {
                    $legS = $durations[$nodes[$k]][$nodes[$k + 1]] * $this->coefficient($courantDt);
                }
                $conduiteS += $legS;
                $arriveeDt = $courantDt->modify('+' . (int) round($legS) . ' seconds');
                $arriveeHhMm = $arriveeDt->format('H:i');

                $creneauFin = $point['creneau_fin'] ?? null;
                if (is_string($creneauFin) && $creneauFin !== '') {
                    $finNorm = substr($creneauFin, 0, 5);
                    if (preg_match('/^\d{2}:\d{2}$/', $finNorm) === 1 && strcmp($arriveeHhMm, $finNorm) > 0) {
                        $creneauxNonRespectes++;
                    }
                }

                $dureeArret = $serviceMin[$ptIdx];
                $surPlaceMin += $dureeArret;
                $arretsOut[] = [
                    'point_id' => (string) $point['id'],
                    'nom' => (string) $point['nom'],
                    'adresse' => $point['adresse'] !== null ? (string) $point['adresse'] : null,
                    'lat' => (float) $point['lat'],
                    'lng' => (float) $point['lng'],
                    'type' => (string) ($point['type'] ?? 'magasin'),
                    'arrivee_prevue' => $arriveeHhMm,
                    'duree_arret_min' => $dureeArret,
                ];

                $courantDt = $arriveeDt->modify('+' . $dureeArret . ' minutes');
            }

            // Dernier tronçon vers le dépôt.
            $lastIdx = $nbTroncons - 1;
            $retourS = $legDurationsS !== null
                ? $legDurationsS[$lastIdx]
                : $durations[$nodes[$lastIdx]][0] * $this->coefficient($courantDt);
            $conduiteS += $retourS;
            $finDt = $courantDt->modify('+' . (int) round($retourS) . ' seconds');

            $conduiteMin = (int) round($conduiteS / 60.0);
            $dureeMin = $this->chargementMin + $conduiteMin + $surPlaceMin;
            $depassementMin = max(0, $dureeMin - $dureeMaxMin);
            if ($dureeMin <= $dureeMaxMin) {
                $niveau = 'ok';
            } elseif ($dureeMin <= $dureeMaxMin + 120) {
                $niveau = 'jaune';
            } else {
                $niveau = 'rouge';
            }

            $totalPoints += count($arretsOut);
            $totalDureeMin += $dureeMin;

            $tourneesOut[] = [
                'chauffeur' => $chauffeurOut,
                'couleur' => $couleur,
                'arrets' => $arretsOut,
                'duree_min' => $dureeMin,
                'conduite_min' => $conduiteMin,
                'sur_place_min' => $surPlaceMin,
                'distance_km' => round($distanceM / 1000.0, 1),
                'chargement_min' => $this->chargementMin,
                'debut' => $debutHhMm,
                'depart' => $heureDepart,
                'fin_prevue' => $finDt->format('H:i'),
                'trafic' => $trafic,
                'niveau' => $niveau,
                'depassement_min' => $depassementMin,
                'creneaux_non_respectes' => $creneauxNonRespectes,
            ];
        }

        $chauffeursMinEstime = $totalDureeMin > 0
            ? (int) ceil($totalDureeMin / (float) $dureeMaxMin)
            : 1;

        return [
            'tournees' => $tourneesOut,
            'total_points' => $totalPoints,
            'total_duree_min' => $totalDureeMin,
            'chargement_min' => $this->chargementMin,
            'points_trop_loin' => $pointsTropLoin,
            'chauffeurs_min_estime' => max(1, $chauffeursMinEstime),
        ];
    }

    /** Coefficient horaire de secours (identique à LegTimer::coefficient). */
    private function coefficient(DateTimeImmutable $moment): float
    {
        $coefficients = $this->predictionConfig['hour_coefficients'] ?? self::DEFAULT_COEFFICIENTS;
        if (!is_array($coefficients)) {
            $coefficients = self::DEFAULT_COEFFICIENTS;
        }
        $coefficients += self::DEFAULT_COEFFICIENTS;
        uksort($coefficients, static fn (string $left, string $right): int => strcmp($left, $right));

        $hour = $moment->format('H:i');
        $value = self::DEFAULT_COEFFICIENTS['00:00'];
        foreach ($coefficients as $start => $factor) {
            if (strcmp((string) $start, $hour) > 0) {
                break;
            }
            $value = (float) $factor;
        }

        return $value > 0 ? $value : 1.0;
    }
}
