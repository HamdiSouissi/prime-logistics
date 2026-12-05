<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use RuntimeException;

/**
 * V1.3.1 — Moteur de répartition automatique de points sur plusieurs tournées.
 *
 * Découpe géométriquement en N secteurs autour du dépôt (12 angles), ordonne
 * chaque tournée avec les solveurs existants (TspSolver / TimeWindowPlanner),
 * améliore localement dans un budget de 4 s, puis estime les heures de passage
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
    public const DEFAULT_HEURE_DEPART = '05:00';

    private const LOCAL_SEARCH_MAX_S = 4.0;
    private const NEIGHBORS_LIMIT = 8;
    private const ANGLES_COUNT = 12;

    /** @var list<string> */
    public const COULEURS = [
        '#D11F2B',
        '#0A84FF',
        '#248A3D',
        '#C77700',
        '#8E5CF5',
        '#00A3A3',
        '#D6336C',
        '#5856D6',
        '#A2845E',
        '#636366',
    ];

    /** @var array<string, float> */
    private const DEFAULT_COEFFICIENTS = [
        '00:00' => 1.00,
        '06:30' => 1.15,
        '07:00' => 1.45,
        '09:30' => 1.20,
        '16:00' => 1.45,
        '19:30' => 1.05,
    ];

    /** @param array<string, mixed> $predictionConfig Section `prediction` de la configuration. */
    public function __construct(
        private readonly OsrmClient $osrm,
        private readonly TomTomClient $tomtom,
        private readonly TspSolver $tsp,
        private readonly array $predictionConfig = [],
        private readonly string $timezone = 'Europe/Paris'
    ) {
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
        int $dureeMaxMin = self::DEFAULT_DUREE_MAX
    ): array {
        $this->validerEntrees($depot, $points, $chauffeurs, $date, $heureDepart, $dureeMaxMin);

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
            if ($seulMin > $dureeMaxMin) {
                $pointsTropLoin[] = [
                    'point_id' => (string) $point['id'],
                    'nom' => (string) $point['nom'],
                    'duree_seul_min' => $seulMin,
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
                $heureDepart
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

        // Précalcul des angles, charges et 8 plus proches voisins.
        $cosLat = cos(deg2rad((float) $depot['lat']));
        $angles = [];
        $charges = [];
        for ($i = 0; $i < $nbPoints; $i++) {
            $dy = (float) $points[$i]['lat'] - (float) $depot['lat'];
            $dx = ((float) $points[$i]['lng'] - (float) $depot['lng']) * $cosLat;
            $angle = atan2($dy, $dx);
            if ($angle < 0.0) {
                $angle += 2.0 * M_PI;
            }
            $angles[$i] = $angle;
            $charges[$i] = (float) $serviceS[$i] + ($durations[0][$i + 1] + $durations[$i + 1][0]) / (float) $nbChauffeurs;
        }
        $voisins = $this->calculerPlusProchesVoisins($nbPoints, $durations);

        // 2-4. Essai de 12 angles de départ (tous les 30°) + recherche locale (4 s max au total, budget partagé).
        $globalDeadlineNs = hrtime(true) + (int) (self::LOCAL_SEARCH_MAX_S * 1_000_000_000);
        $budgetParAngleNs = (int) ((self::LOCAL_SEARCH_MAX_S / (float) self::ANGLES_COUNT) * 1_000_000_000);
        $bestAffectation = null;
        $bestScore = INF;

        for ($a = 0; $a < self::ANGLES_COUNT; $a++) {
            $offset = ($a * 2.0 * M_PI) / (float) self::ANGLES_COUNT;
            $secteurs = $this->decouperSecteurs($nbPoints, $nbChauffeurs, $angles, $charges, $points, $offset);

            $tourneesOrd = [];
            foreach ($secteurs as $secteur) {
                $tourneesOrd[] = $this->ordonnerSecteurComplet(
                    $secteur,
                    $points,
                    $durations,
                    $distances,
                    $serviceS,
                    $date,
                    $heureDepart
                );
            }

            $angleDeadlineNs = min($globalDeadlineNs, hrtime(true) + $budgetParAngleNs);
            if (hrtime(true) < $angleDeadlineNs) {
                $tourneesOrd = $this->ameliorationLocale(
                    $tourneesOrd,
                    $durations,
                    $serviceS,
                    $voisins,
                    $dureeMaxMin,
                    $angleDeadlineNs
                );
            }

            $score = $this->scoreGlobal($tourneesOrd, $durations, $serviceS, $dureeMaxMin);
            if ($score < $bestScore - 1e-6) {
                $bestScore = $score;
                $bestAffectation = $tourneesOrd;
            }
        }

        // 5. Ordre final de chaque tournée retenue avec l'algorithme complet existant.
        $ordresFinaux = [];
        foreach ($bestAffectation ?? array_fill(0, $nbChauffeurs, []) as $secteur) {
            $ordresFinaux[] = $this->ordonnerSecteurComplet(
                $secteur,
                $points,
                $durations,
                $distances,
                $serviceS,
                $date,
                $heureDepart
            );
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
        array $modifiees
    ): array {
        $this->validerDateHeureDuree($depot, $date, $heureDepart, $dureeMaxMin);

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
            if ($seulMin > $dureeMaxMin) {
                $pointsTropLoin[] = [
                    'point_id' => (string) $point['id'],
                    'nom' => (string) $point['nom'],
                    'duree_seul_min' => $seulMin,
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
                $heureDepart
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
    private function ordonnerSecteurComplet(
        array $secteur,
        array $points,
        array $durations,
        array $distances,
        array $serviceS,
        string $date,
        string $heureDepart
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
            $solved = $this->tsp->solve($subDur, $subDist);
            $localOrder = $solved['order'];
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

    /**
     * Amélioration locale (déplacement / échange sur les 8 plus proches voisins) avec
     * réordonnancement rapide (plus proche voisin + 2-opt), bornée dans le temps.
     *
     * @param list<list<int>> $tournees
     * @param list<list<float>> $durations
     * @param list<int> $serviceS
     * @param list<list<int>> $voisins
     * @return list<list<int>>
     */
    private function ameliorationLocale(
        array $tournees,
        array $durations,
        array $serviceS,
        array $voisins,
        int $dureeMaxMin,
        int $deadlineNs
    ): array {
        $nbT = count($tournees);
        $dureesMin = [];
        for ($t = 0; $t < $nbT; $t++) {
            $dureesMin[$t] = $this->dureeTourneeMinutes($tournees[$t], $durations, $serviceS);
        }

        $scoreCourant = $this->scoreDepuisDurees($dureesMin, $dureeMaxMin);

        // Pré-indexation rapide des 8 voisins pour tester l'adjacence en O(1).
        $voisinMap = [];
        foreach ($voisins as $pt => $liste) {
            foreach ($liste as $v) {
                $voisinMap[$pt][$v] = true;
            }
        }

        $maxPasses = 20;
        for ($pass = 0; $pass < $maxPasses; $pass++) {
            if (hrtime(true) >= $deadlineNs) {
                break;
            }
            $ameliore = false;

            // 1. Déplacements : un point u de A vers B (où B a au moins un des 8 voisins de u, ou B vide).
            for ($a = 0; $a < $nbT; $a++) {
                if (count($tournees[$a]) <= 1) {
                    continue;
                }
                foreach ($tournees[$a] as $posA => $u) {
                    if (hrtime(true) >= $deadlineNs) {
                        return $tournees;
                    }
                    $ciblesB = [];
                    for ($b = 0; $b < $nbT; $b++) {
                        if ($b === $a) {
                            continue;
                        }
                        if ($tournees[$b] === []) {
                            $ciblesB[] = $b;
                            continue;
                        }
                        foreach ($tournees[$b] as $v) {
                            if (isset($voisinMap[$u][$v]) || isset($voisinMap[$v][$u])) {
                                $ciblesB[] = $b;
                                break;
                            }
                        }
                    }

                    foreach ($ciblesB as $b) {
                        $candA = $tournees[$a];
                        array_splice($candA, $posA, 1);
                        $candA = $this->ordonnerRapide($candA, $durations);
                        $candB = $this->ordonnerRapide(array_merge($tournees[$b], [$u]), $durations);

                        $dA = $this->dureeTourneeMinutes($candA, $durations, $serviceS);
                        $dB = $this->dureeTourneeMinutes($candB, $durations, $serviceS);

                        $nouvellesDurees = $dureesMin;
                        $nouvellesDurees[$a] = $dA;
                        $nouvellesDurees[$b] = $dB;
                        $nouveauScore = $this->scoreDepuisDurees($nouvellesDurees, $dureeMaxMin);

                        if ($nouveauScore < $scoreCourant - 1e-6) {
                            $tournees[$a] = $candA;
                            $tournees[$b] = $candB;
                            $dureesMin[$a] = $dA;
                            $dureesMin[$b] = $dB;
                            $scoreCourant = $nouveauScore;
                            $ameliore = true;
                            break 3;
                        }
                    }
                }
            }

            if ($ameliore) {
                continue;
            }

            // 2. Échanges : u dans A et v dans B (A < B), liés par les 8 plus proches voisins.
            for ($a = 0; $a < $nbT - 1; $a++) {
                if ($tournees[$a] === []) {
                    continue;
                }
                for ($b = $a + 1; $b < $nbT; $b++) {
                    if ($tournees[$b] === []) {
                        continue;
                    }
                    foreach ($tournees[$a] as $posA => $u) {
                        foreach ($tournees[$b] as $posB => $v) {
                            if (hrtime(true) >= $deadlineNs) {
                                return $tournees;
                            }
                            if (!isset($voisinMap[$u][$v]) && !isset($voisinMap[$v][$u])) {
                                continue;
                            }
                            $candA = $tournees[$a];
                            $candB = $tournees[$b];
                            $candA[$posA] = $v;
                            $candB[$posB] = $u;
                            $candA = $this->ordonnerRapide($candA, $durations);
                            $candB = $this->ordonnerRapide($candB, $durations);

                            $dA = $this->dureeTourneeMinutes($candA, $durations, $serviceS);
                            $dB = $this->dureeTourneeMinutes($candB, $durations, $serviceS);

                            $nouvellesDurees = $dureesMin;
                            $nouvellesDurees[$a] = $dA;
                            $nouvellesDurees[$b] = $dB;
                            $nouveauScore = $this->scoreDepuisDurees($nouvellesDurees, $dureeMaxMin);

                            if ($nouveauScore < $scoreCourant - 1e-6) {
                                $tournees[$a] = $candA;
                                $tournees[$b] = $candB;
                                $dureesMin[$a] = $dA;
                                $dureesMin[$b] = $dB;
                                $scoreCourant = $nouveauScore;
                                $ameliore = true;
                                break 4;
                            }
                        }
                    }
                }
            }

            if (!$ameliore) {
                break;
            }
        }

        return $tournees;
    }

    /** Réordonnancement rapide d'un secteur : plus proche voisin depuis le dépôt + 2-opt. */
    private function ordonnerRapide(array $secteur, array $durations): array
    {
        $n = count($secteur);
        if ($n <= 2) {
            return array_values($secteur);
        }

        $restants = array_values($secteur);
        $ordre = [];
        $courantMat = 0;
        while ($restants !== []) {
            $bestIdx = 0;
            $bestDur = INF;
            foreach ($restants as $idx => $pt) {
                $d = $durations[$courantMat][$pt + 1];
                if ($d < $bestDur) {
                    $bestDur = $d;
                    $bestIdx = $idx;
                }
            }
            $choisi = $restants[$bestIdx];
            $ordre[] = $choisi;
            array_splice($restants, $bestIdx, 1);
            $courantMat = $choisi + 1;
        }

        // 2-opt rapide (jusqu'à 4 passes).
        for ($p = 0; $p < 4; $p++) {
            $changed = false;
            for ($i = 0; $i < $n - 1; $i++) {
                $prevMat = $i === 0 ? 0 : $ordre[$i - 1] + 1;
                $aMat = $ordre[$i] + 1;
                for ($j = $i + 1; $j < $n; $j++) {
                    $bMat = $ordre[$j] + 1;
                    $nextMat = $j === $n - 1 ? 0 : $ordre[$j + 1] + 1;

                    $avant = $durations[$prevMat][$aMat] + $durations[$bMat][$nextMat];
                    $apres = $durations[$prevMat][$bMat] + $durations[$aMat][$nextMat];
                    if ($apres + 1e-6 < $avant) {
                        $segment = array_reverse(array_slice($ordre, $i, $j - $i + 1));
                        array_splice($ordre, $i, $j - $i + 1, $segment);
                        $changed = true;
                        $aMat = $ordre[$i] + 1;
                    }
                }
            }
            if (!$changed) {
                break;
            }
        }

        return $ordre;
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
     * Score : somme des durées + 5 × minutes au-delà du maximum + 0,3 × (plus longue - plus courte).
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
        $min = INF;
        $max = -INF;
        foreach ($dureesMin as $d) {
            $somme += $d;
            if ($d > $dureeMaxMin) {
                $depassement += ($d - $dureeMaxMin);
            }
            if ($d < $min) {
                $min = $d;
            }
            if ($d > $max) {
                $max = $d;
            }
        }

        return $somme + 5.0 * $depassement + 0.3 * ($max - $min);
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
        $tomtomSet = array_flip($indicesTomTom);

        $tourneesOut = [];
        $totalPoints = 0;
        $totalDureeMin = 0;

        foreach ($ordres as $idx => $ordre) {
            $ch = $chauffeurs[$idx];
            $couleur = self::COULEURS[$idx % count(self::COULEURS)];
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
            $dureeMin = $conduiteMin + $surPlaceMin;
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
