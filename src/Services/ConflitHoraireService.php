<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\CouleursTournees;

/**
 * Détection des conflits d'horaires lors d'une affectation (Lot B) et
 * inventaire des problèmes à régler sur les 30 prochains jours (Lot C).
 */
final class ConflitHoraireService
{
    private const HEURE_DEFAUT = '05:00';
    private static ?bool $colonneConflitIgnore = null;

    public static function reinitialiserCacheSchema(): void
    {
        self::$colonneConflitIgnore = null;
    }

    public function __construct(
        private readonly \PDO $pdo,
        private readonly ?TourTypeStatsService $stats = null
    ) {
    }

    private function aColonneConflitIgnore(): bool
    {
        if (self::$colonneConflitIgnore !== null) {
            return self::$colonneConflitIgnore;
        }
        try {
            $stmt = $this->pdo->query(
                "SELECT 1 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE()
                   AND TABLE_NAME = 'affectations'
                   AND COLUMN_NAME = 'conflit_ignore'
                 LIMIT 1"
            );
            self::$colonneConflitIgnore = $stmt !== false && $stmt->fetchColumn() !== false;
        } catch (\Throwable) {
            self::$colonneConflitIgnore = false;
        }
        return self::$colonneConflitIgnore;
    }

    public static function heureEnMinutes(string $hhmm): int
    {
        if (preg_match('/^(\d{2}):(\d{2})/', trim($hhmm), $m) !== 1) {
            return 300; // 05:00 par défaut
        }
        return ((int) $m[1]) * 60 + ((int) $m[2]);
    }

    public static function minutesEnHeure(int $minutes): string
    {
        $mod = (($minutes % 1440) + 1440) % 1440;
        $h = intdiv($mod, 60);
        $m = $mod % 60;
        return sprintf('%02d:%02d', $h, $m);
    }

    public static function plagesSeChevauchent(int $debut1, int $fin1, int $debut2, int $fin2): bool
    {
        return $debut1 < $fin2 && $debut2 < $fin1;
    }

    private function statsService(): TourTypeStatsService
    {
        return $this->stats ?? new TourTypeStatsService($this->pdo);
    }

    /**
     * Vérifie si une nouvelle affectation ou modification entre en conflit avec les
     * tournées prévues / en cours du même chauffeur à cette date.
     *
     * @param list<string>|null $pointIds
     * @return array{
     *   niveau: 'aucun'|'meme_jour'|'chevauchement',
     *   nouvelle: array{debut: string, fin: string},
     *   autres: list<array{affectation_id: string, nom: string, debut: string, fin: string, chevauche: bool}>
     * }
     */
    public function verifier(
        string $entrepriseId,
        string $date,
        string $chauffeurId,
        string $departPrevu,
        ?string $tourTypeId = null,
        ?array $pointIds = null,
        ?string $exclureAffectationId = null
    ): array {
        $stats = $this->statsService();
        $debutStr = preg_match('/^([01]\d|2[0-3]):[0-5]\d/', trim($departPrevu), $m) === 1
            ? substr(trim($departPrevu), 0, 5)
            : self::HEURE_DEFAUT;

        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'tt.couleur' : 'NULL';
        $sql = "SELECT a.id, a.tournee_type_id, a.depart_prevu, a.statut, tt.nom AS tournee_type_nom, {$colCouleur} AS tournee_type_couleur
                FROM affectations a
                JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
                WHERE a.entreprise_id = ?
                  AND a.date = ?
                  AND a.chauffeur_id = ?
                  AND a.statut IN ('prevue', 'en_cours')";
        $params = [$entrepriseId, $date, $chauffeurId];
        if ($exclureAffectationId !== null && $exclureAffectationId !== '') {
            $sql .= ' AND a.id <> ?';
            $params[] = $exclureAffectationId;
        }
        $sql .= ' ORDER BY a.depart_prevu ASC, a.cree_le ASC';

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $existantes = $stmt->fetchAll(\PDO::FETCH_ASSOC);

        $ttIds = [];
        if ($tourTypeId !== null && $tourTypeId !== '') {
            $ttIds[] = $tourTypeId;
        }
        foreach ($existantes as $row) {
            $ttIds[] = (string) $row['tournee_type_id'];
        }
        $dureesMap = $stats->dureesEstimeesTourneesTypes($entrepriseId, $ttIds);

        $dureeS = 0;
        if ($tourTypeId !== null && $tourTypeId !== '') {
            $dureeS = $dureesMap[$tourTypeId] ?? 0;
        } elseif ($pointIds !== null && $pointIds !== []) {
            $dureeS = $stats->dureeEstimeePoints($entrepriseId, $pointIds);
        }

        $debut1 = self::heureEnMinutes($debutStr);
        $fin1 = $debut1 + max(0, (int) round($dureeS / 60));

        $autres = [];
        $aChevauchement = false;
        foreach ($existantes as $row) {
            $debutAutre = $row['depart_prevu'] !== null && $row['depart_prevu'] !== ''
                ? substr((string) $row['depart_prevu'], 0, 5)
                : self::HEURE_DEFAUT;
            $dureeAutreS = $dureesMap[(string) $row['tournee_type_id']] ?? 0;
            $debut2 = self::heureEnMinutes($debutAutre);
            $fin2 = $debut2 + max(0, (int) round($dureeAutreS / 60));

            $chevauche = self::plagesSeChevauchent($debut1, $fin1, $debut2, $fin2);
            if ($chevauche) {
                $aChevauchement = true;
            }
            $autres[] = [
                'affectation_id' => (string) $row['id'],
                'nom' => (string) $row['tournee_type_nom'],
                'couleur' => isset($row['tournee_type_couleur']) && is_string($row['tournee_type_couleur']) && $row['tournee_type_couleur'] !== '' ? (string) $row['tournee_type_couleur'] : null,
                'debut' => $debutAutre,
                'fin' => '~' . self::minutesEnHeure($fin2),
                'chevauche' => $chevauche,
            ];
        }

        $niveau = 'aucun';
        if ($aChevauchement) {
            $niveau = 'chevauchement';
        } elseif ($autres !== []) {
            $niveau = 'meme_jour';
        }

        return [
            'niveau' => $niveau,
            'nouvelle' => [
                'debut' => $debutStr,
                'fin' => '~' . self::minutesEnHeure($fin1),
            ],
            'autres' => $autres,
        ];
    }

    /**
     * Liste les problèmes du planning sur [aujourd'hui, aujourd'hui + 30 jours] :
     * - chevauchement d'horaires (non ignoré),
     * - chauffeur désactivé avec tournée prévue,
     * - tournée sans aucun point actif.
     *
     * @return array{total: int, problemes: list<array<string, mixed>>}
     */
    public function listerProblemes(string $entrepriseId, ?string $aujourdhui = null): array
    {
        $debutFenetre = $aujourdhui !== null && $aujourdhui !== '' ? $aujourdhui : date('Y-m-d');
        $finFenetre = (new \DateTimeImmutable($debutFenetre))->modify('+30 days')->format('Y-m-d');

        // Une seule vérification de schéma pour les colonnes optionnelles (conflit_ignore, couleur)
        // afin de conserver le budget strict de requêtes SQL de listerProblemes().
        $colsOptionnelles = [];
        try {
            $stmtCols = $this->pdo->query(
                "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE()
                   AND ((TABLE_NAME = 'affectations' AND COLUMN_NAME = 'conflit_ignore')
                     OR (TABLE_NAME = 'tournees_types' AND COLUMN_NAME = 'couleur'))"
            );
            foreach ($stmtCols ? $stmtCols->fetchAll(\PDO::FETCH_ASSOC) : [] as $c) {
                $colsOptionnelles[$c['TABLE_NAME'] . '.' . $c['COLUMN_NAME']] = true;
            }
        } catch (\Throwable) {
            // Colonnes absentes : valeurs par défaut ci-dessous.
        }
        $colConflitIgnore = isset($colsOptionnelles['affectations.conflit_ignore'])
            ? 'a.conflit_ignore'
            : '0 AS conflit_ignore';
        $colCouleur = isset($colsOptionnelles['tournees_types.couleur'])
            ? 'tt.couleur'
            : 'NULL';

        $stmt = $this->pdo->prepare(
            "SELECT a.id, a.date, a.tournee_type_id, a.chauffeur_id, a.depart_prevu, a.statut,
                    {$colConflitIgnore},
                    tt.nom AS tournee_type_nom, {$colCouleur} AS tournee_type_couleur, tt.ponctuelle AS tournee_type_ponctuelle,
                    u.nom AS chauffeur_nom, u.actif AS chauffeur_actif,
                    (SELECT COUNT(*)
                     FROM tournees_types_lieux ttl
                     JOIN lieux l ON l.id = ttl.lieu_id AND l.entreprise_id = a.entreprise_id
                     WHERE ttl.tournee_type_id = a.tournee_type_id
                       AND ttl.archive = 0
                       AND l.archive = 0) AS points_actifs
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ?
               AND a.date >= ?
               AND a.date <= ?
               AND a.statut IN ('prevue', 'en_cours')
             ORDER BY a.date ASC, a.depart_prevu ASC, tt.nom ASC"
        );
        $stmt->execute([$entrepriseId, $debutFenetre, $finFenetre]);
        $rows = $stmt->fetchAll(\PDO::FETCH_ASSOC);

        if ($rows === []) {
            return ['total' => 0, 'problemes' => []];
        }

        $stats = $this->statsService();
        $ttIds = array_map(static fn (array $r): string => (string) $r['tournee_type_id'], $rows);
        $dureesCache = $stats->dureesEstimeesTourneesTypes($entrepriseId, $ttIds);
        // V1.6 (M8) : ne recalcule points_actifs et durées que pour les affectations ayant un écart dans affectations_points (1 seule requête).
        $effectifsParAff = [];
        $dureesAff = [];
        try {
            $affIds = array_map(static fn (array $r): string => (string) $r['id'], $rows);
            $mq = implode(', ', array_fill(0, count($affIds), '?'));
            $stE = $this->pdo->prepare("SELECT DISTINCT affectation_id FROM affectations_points WHERE affectation_id IN ($mq)");
            $stE->execute($affIds);
            $avecEcarts = array_fill_keys(array_map('strval', $stE->fetchAll(\PDO::FETCH_COLUMN)), true);
            if ($avecEcarts !== []) {
                $aRecalc = array_values(array_filter($rows, static fn (array $r): bool => isset($avecEcarts[(string) $r['id']])));
                $effectifsParAff = (new \PrimeLogistics\Repositories\PointsAffectationRepository($this->pdo, $entrepriseId))->lieuxEffectifs($aRecalc);
                $dureesAff = $stats->dureesEstimeesAffectations($entrepriseId, $aRecalc);
            }
        } catch (\PDOException) {
            // Migration 023 absente : les comptes SQL de tournees_types_lieux font foi.
        }
        $items = [];
        foreach ($rows as $row) {
            $aid = (string) $row['id'];
            $ttId = (string) $row['tournee_type_id'];
            $dureeS = $dureesAff[$aid] ?? ($dureesCache[$ttId] ?? 0);
            $debutStr = $row['depart_prevu'] !== null && $row['depart_prevu'] !== ''
                ? substr((string) $row['depart_prevu'], 0, 5)
                : self::HEURE_DEFAUT;
            $debutMin = self::heureEnMinutes($debutStr);
            $finMin = $debutMin + max(0, (int) round($dureeS / 60));

            $items[] = [
                'id' => $aid,
                'date' => (string) $row['date'],
                'tourtype_id' => $ttId,
                'ponctuelle' => !empty($row['tournee_type_ponctuelle']),
                'nom' => (string) $row['tournee_type_nom'],
                'couleur' => isset($row['tournee_type_couleur']) && is_string($row['tournee_type_couleur']) && $row['tournee_type_couleur'] !== '' ? (string) $row['tournee_type_couleur'] : null,
                'chauffeur_id' => (string) $row['chauffeur_id'],
                'chauffeur_nom' => (string) $row['chauffeur_nom'],
                'chauffeur_actif' => (int) $row['chauffeur_actif'] === 1,
                'debut' => $debutStr,
                'fin' => '~' . self::minutesEnHeure($finMin),
                'debut_min' => $debutMin,
                'fin_min' => $finMin,
                'statut' => (string) $row['statut'],
                'conflit_ignore' => (int) ($row['conflit_ignore'] ?? 0) === 1,
                'points_actifs' => isset($effectifsParAff[$aid]) ? count($effectifsParAff[$aid]) : (int) ($row['points_actifs'] ?? 0),
            ];
        }

        $problemes = [];

        // 1. Chevauchements d'horaires par (date, chauffeur_id)
        $parJourChauffeur = [];
        foreach ($items as $it) {
            $parJourChauffeur[$it['date'] . '|' . $it['chauffeur_id']][] = $it;
        }
        foreach ($parJourChauffeur as $groupe) {
            $n = count($groupe);
            if ($n < 2) {
                continue;
            }
            $pairesVues = [];
            for ($i = 0; $i < $n; $i++) {
                for ($j = $i + 1; $j < $n; $j++) {
                    $a = $groupe[$i];
                    $b = $groupe[$j];
                    if (!self::plagesSeChevauchent($a['debut_min'], $a['fin_min'], $b['debut_min'], $b['fin_min'])) {
                        continue;
                    }
                    if ($a['conflit_ignore'] && $b['conflit_ignore']) {
                        continue;
                    }
                    $clePaire = $a['id'] < $b['id'] ? $a['id'] . '|' . $b['id'] : $b['id'] . '|' . $a['id'];
                    if (isset($pairesVues[$clePaire])) {
                        continue;
                    }
                    $pairesVues[$clePaire] = true;

                    $prenom = explode(' ', trim($a['chauffeur_nom']))[0] ?: $a['chauffeur_nom'];
                    $problemes[] = [
                        'id' => 'chevauchement-' . $a['id'] . '-' . $b['id'],
                        'type' => 'chevauchement',
                        'date' => $a['date'],
                        '_ordre_heure' => min($a['debut_min'], $b['debut_min']),
                        'chauffeur' => [
                            'id' => $a['chauffeur_id'],
                            'nom' => $a['chauffeur_nom'],
                        ],
                        'affectations' => [
                            self::formaterAffectationProbleme($a),
                            self::formaterAffectationProbleme($b),
                        ],
                        'message' => sprintf(
                            '%s a %s (%s → %s) et %s (%s → %s) aux mêmes heures.',
                            $prenom,
                            $a['nom'],
                            $a['debut'],
                            $a['fin'],
                            $b['nom'],
                            $b['debut'],
                            $b['fin']
                        ),
                    ];
                }
            }
        }

        // 2. Chauffeur désactivé avec tournée prévue
        // 3. Tournée sans point actif
        foreach ($items as $it) {
            if (!$it['chauffeur_actif'] && $it['statut'] === 'prevue') {
                $prenom = explode(' ', trim($it['chauffeur_nom']))[0] ?: $it['chauffeur_nom'];
                $problemes[] = [
                    'id' => 'chauffeur_inactif-' . $it['id'],
                    'type' => 'chauffeur_inactif',
                    'date' => $it['date'],
                    '_ordre_heure' => $it['debut_min'],
                    'chauffeur' => [
                        'id' => $it['chauffeur_id'],
                        'nom' => $it['chauffeur_nom'],
                    ],
                    'affectations' => [self::formaterAffectationProbleme($it)],
                    'message' => sprintf('Le compte de %s est désactivé pour %s (%s).', $prenom, $it['nom'], $it['debut']),
                ];
            }

            if ($it['points_actifs'] === 0) {
                $problemes[] = [
                    'id' => 'sans_point-' . $it['id'],
                    'type' => 'sans_point',
                    'date' => $it['date'],
                    '_ordre_heure' => $it['debut_min'],
                    'chauffeur' => [
                        'id' => $it['chauffeur_id'],
                        'nom' => $it['chauffeur_nom'],
                    ],
                    'affectations' => [self::formaterAffectationProbleme($it)],
                    'message' => sprintf('La tournée %s n’a plus aucun point actif.', $it['nom']),
                ];
            }
        }

        usort($problemes, static function (array $p1, array $p2): int {
            $cmpDate = strcmp((string) $p1['date'], (string) $p2['date']);
            if ($cmpDate !== 0) {
                return $cmpDate;
            }
            return ((int) $p1['_ordre_heure']) <=> ((int) $p2['_ordre_heure']);
        });

        foreach ($problemes as &$p) {
            unset($p['_ordre_heure']);
        }
        unset($p);

        return [
            'total' => count($problemes),
            'problemes' => $problemes,
        ];
    }

    /**
     * @param array<string, mixed> $it
     * @return array<string, mixed>
     */
    private static function formaterAffectationProbleme(array $it): array
    {
        return [
            'id' => $it['id'],
            'tourtype_id' => $it['tourtype_id'],
            'ponctuelle' => $it['ponctuelle'],
            'nom' => $it['nom'],
            'debut' => $it['debut'],
            'fin' => $it['fin'],
            'statut' => $it['statut'],
        ];
    }
}
