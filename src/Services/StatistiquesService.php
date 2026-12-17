<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/**
 * Statistiques du bureau (V1.4) : ponctualité, écart de fin, km par livraison, taux d'échec,
 * durée moyenne par tournée type et recommandations, sur les tournées terminées de l'entreprise.
 * Action en lecture `stats.bureau` (admin et dispatcher uniquement). Aucune donnée inventée :
 * une mesure sans donnée vaut null.
 */
final class StatistiquesService
{
    /** Périodes proposées → nombre de jours. */
    private const PERIODES = ['4s' => 28, '3m' => 90, 'annee' => 365];
    /** Une arrivée est « à l'heure » jusqu'à cette tolérance (minutes). */
    private const TOLERANCE_MIN = 5;
    /** Seuil (minutes) à partir duquel une tournée type est jugée en dépassement. */
    private const SEUIL_DEPASSEMENT_MIN = 10;

    public function __construct(private readonly \PDO $pdo)
    {
    }

    /** @return array<string, mixed> */
    public function calculer(string $entrepriseId, string $periode, string $vue = 'global', ?array $filtre = null): array
    {
        $filtre = $this->filtreValide($filtre);
        $vue = in_array($vue, ['global', 'tournees', 'chauffeurs', 'points'], true) ? $vue : 'global';
        $cle = isset(self::PERIODES[$periode]) ? $periode : '4s';
        $jours = self::PERIODES[$cle];
        $aujourdhui = new \DateTimeImmutable('today');
        $debut = $aujourdhui->modify('-' . ($jours - 1) . ' days');
        $debutPrecedent = $debut->modify('-' . $jours . ' days');
        $finPrecedent = $debut->modify('-1 day');

        $courant = $this->indicateurs($entrepriseId, $debut, $aujourdhui, $filtre);
        $precedent = $this->indicateurs($entrepriseId, $debutPrecedent, $finPrecedent, $filtre);

        return [
            'periode' => $cle,
            'vue' => $vue,
            'filtre' => $filtre,
            'classement' => $vue === 'global' ? [] : $this->classement($entrepriseId, $vue, $debut, $aujourdhui),
            'du' => $debut->format('Y-m-d'),
            'au' => $aujourdhui->format('Y-m-d'),
            'tournees' => $courant['tournees'],
            'livraisons' => $courant['faits'],
            'indicateurs' => [
                'livraisons' => $this->mesure((float) $courant['faits'], (float) $precedent['faits']),
                'sur_place_min' => $this->mesure($courant['sur_place_min'], $precedent['sur_place_min']),
                'ponctualite_pct' => $this->mesure($courant['ponctualite_pct'], $precedent['ponctualite_pct']),
                'ecart_fin_min' => $this->mesure($courant['ecart_fin_min'], $precedent['ecart_fin_min']),
                'km_par_livraison' => $this->mesure($courant['km_par_livraison'], $precedent['km_par_livraison']),
                'taux_echec_pct' => $this->mesure($courant['taux_echec_pct'], $precedent['taux_echec_pct']),
            ],
            'semaines' => $this->serie($entrepriseId, $debut, $aujourdhui, $filtre, 'DATE_SUB(t.date, INTERVAL WEEKDAY(t.date) DAY)', 'cle ASC'),
            'jours_semaine' => $this->joursSemaine($entrepriseId, $debut, $aujourdhui, $filtre),
            'motifs_echec' => $this->motifsEchec($entrepriseId, $debut, $aujourdhui, $filtre),
            'recents' => $filtre !== null ? $this->recents($entrepriseId, $debut, $aujourdhui, $filtre) : [],
            'par_type' => $this->parType($entrepriseId, $debut, $aujourdhui, $filtre),
            'recommandations' => $filtre === null && $vue === 'global' ? $this->recommandations($entrepriseId, $debut, $aujourdhui, $courant) : [],
            'jours_historique' => $this->joursHistorique($entrepriseId),
        ];
    }

    /** @return array{type: string, id: string}|null */
    private function filtreValide(?array $filtre): ?array
    {
        $type = is_string($filtre['type'] ?? null) ? (string) $filtre['type'] : '';
        $id = is_string($filtre['id'] ?? null) ? trim((string) $filtre['id']) : '';
        if ($id === '' || strlen($id) > 64 || !in_array($type, ['tournee', 'chauffeur', 'point'], true)) {
            return null;
        }

        return ['type' => $type, 'id' => $id];
    }

    /**
     * Condition SQL sur la tournée (alias `t`) et valeur liée ; chaîne vide sans filtre.
     *
     * @return array{0: string, 1: list<string>}
     */
    private function conditionTournee(?array $filtre): array
    {
        return match ($filtre['type'] ?? null) {
            'tournee' => [' AND t.tournee_type_id = ?', [$filtre['id']]],
            'chauffeur' => [' AND t.chauffeur_id = ?', [$filtre['id']]],
            'point' => [' AND EXISTS (SELECT 1 FROM arrets ax WHERE ax.tournee_id = t.id AND ax.lieu_id = ?)', [$filtre['id']]],
            default => ['', []],
        };
    }

    /** @return array{valeur: float|null, delta: float|null} */
    private function mesure(?float $valeur, ?float $precedent): array
    {
        return [
            'valeur' => $valeur,
            'delta' => $valeur !== null && $precedent !== null ? round($valeur - $precedent, 1) : null,
        ];
    }

    /** @return array<string, mixed> */
    private function indicateurs(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, ?array $filtre = null): array
    {
        $tournees = $this->tourneesTerminees($entrepriseId, $debut, $fin, $filtre);
        [$condT, $paramsT] = $this->conditionTournee($filtre);
        $condPoint = ($filtre['type'] ?? null) === 'point' ? ' AND a.lieu_id = ?' : '';
        $paramsPoint = $condPoint !== '' ? [$filtre['id']] : [];

        $ecarts = [];
        $distanceM = 0;
        foreach ($tournees as $t) {
            $ecart = EcartTournee::minutes($t, (int) ($t['pauses_s'] ?? 0));
            if ($ecart !== null) {
                $ecarts[] = $ecart;
            }
            $distanceM += (int) ($t['distance_m'] ?? 0);
        }

        $stmt = $this->pdo->prepare(
            'SELECT
                SUM(a.statut = \'fait\') AS faits,
                SUM(a.statut = \'echec\') AS echecs,
                SUM(a.statut = \'fait\' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL) AS mesures,
                SUM(a.statut = \'fait\' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL
                    AND TIMESTAMPDIFF(MINUTE, a.arrivee_prevue, a.arrivee_reelle) <= ?) AS a_l_heure,
                AVG(CASE WHEN a.statut = \'fait\' AND a.duree_s > 0 THEN a.duree_s END) AS sur_place_s
             FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ?' . $condT . $condPoint
        );
        $stmt->execute([self::TOLERANCE_MIN, $entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d'), ...$paramsT, ...$paramsPoint]);
        $a = $stmt->fetch(\PDO::FETCH_ASSOC) ?: [];
        $faits = (int) ($a['faits'] ?? 0);
        $echecs = (int) ($a['echecs'] ?? 0);
        $mesures = (int) ($a['mesures'] ?? 0);

        return [
            'tournees' => count($tournees),
            'faits' => $faits,
            'echecs' => $echecs,
            'sur_place_min' => ($a['sur_place_s'] ?? null) !== null ? round((float) $a['sur_place_s'] / 60, 1) : null,
            'ponctualite_pct' => $mesures > 0 ? round(100 * (int) $a['a_l_heure'] / $mesures, 1) : null,
            // Écart de fin et km décrivent une tournée entière : sans objet pour un point seul.
            'ecart_fin_min' => $ecarts !== [] && ($filtre['type'] ?? null) !== 'point' ? round(array_sum($ecarts) / count($ecarts), 1) : null,
            'km_par_livraison' => $faits > 0 && $distanceM > 0 && ($filtre['type'] ?? null) !== 'point' ? round($distanceM / 1000 / $faits, 1) : null,
            'taux_echec_pct' => ($faits + $echecs) > 0 ? round(100 * $echecs / ($faits + $echecs), 1) : null,
        ];
    }

    /** @return list<array<string, mixed>> */
    private function tourneesTerminees(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, ?array $filtre = null): array
    {
        [$cond, $params] = $this->conditionTournee($filtre);
        $stmt = $this->pdo->prepare(
            'SELECT t.id, t.tournee_type_nom, t.depart_reel, t.fin_reelle, t.fin_prevue, t.duree_prevue_s, t.pauses_s, t.distance_m
             FROM tournees t
             WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ?' . $cond
        );
        $stmt->execute([$entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d'), ...$params]);

        return $stmt->fetchAll(\PDO::FETCH_ASSOC);
    }

    /**
     * Durée moyenne réelle (hors pauses) par tournée type, toutes les tournées types récurrentes listées.
     *
     * @return list<array{nom: string, duree_min: int|null, tournees: int, ecart_min: float|null}>
     */
    private function parType(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, ?array $filtre = null): array
    {
        $types = $this->pdo->prepare('SELECT nom FROM tournees_types WHERE entreprise_id = ? AND ponctuelle = 0 ORDER BY nom ASC');
        $types->execute([$entrepriseId]);
        $parNom = [];
        foreach ($types->fetchAll(\PDO::FETCH_COLUMN) as $nom) {
            $parNom[(string) $nom] = ['durees' => [], 'ecarts' => []];
        }
        foreach ($this->tourneesTerminees($entrepriseId, $debut, $fin, $filtre) as $t) {
            $nom = trim((string) ($t['tournee_type_nom'] ?? ''));
            $d = strtotime((string) ($t['depart_reel'] ?? ''));
            $f = strtotime((string) ($t['fin_reelle'] ?? ''));
            if ($nom === '' || !isset($parNom[$nom]) || $d === false || $f === false || $f <= $d) {
                continue;
            }
            $parNom[$nom]['durees'][] = max(0, $f - $d - (int) ($t['pauses_s'] ?? 0));
            $ecart = EcartTournee::minutes($t, (int) ($t['pauses_s'] ?? 0));
            if ($ecart !== null) {
                $parNom[$nom]['ecarts'][] = $ecart;
            }
        }
        $out = [];
        foreach ($parNom as $nom => $m) {
            $n = count($m['durees']);
            $out[] = [
                'nom' => (string) $nom,
                'duree_min' => $n > 0 ? (int) round(array_sum($m['durees']) / $n / 60) : null,
                'tournees' => $n,
                'ecart_min' => $m['ecarts'] !== [] ? round(array_sum($m['ecarts']) / count($m['ecarts']), 1) : null,
            ];
        }

        return $out;
    }

    /**
     * Agrégat des arrêts regroupés par une expression SQL (semaine, jour…).
     *
     * @return list<array<string, mixed>>
     */
    private function serie(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, ?array $filtre, string $expr, string $ordre): array
    {
        [$condT, $paramsT] = $this->conditionTournee($filtre);
        $condPoint = ($filtre['type'] ?? null) === 'point' ? ' AND a.lieu_id = ?' : '';
        $paramsPoint = $condPoint !== '' ? [$filtre['id']] : [];
        $stmt = $this->pdo->prepare(
            'SELECT ' . $expr . ' AS cle,
                SUM(a.statut = \'fait\') AS faits,
                SUM(a.statut = \'echec\') AS echecs,
                SUM(a.statut = \'fait\' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL) AS mesures,
                SUM(a.statut = \'fait\' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL
                    AND TIMESTAMPDIFF(MINUTE, a.arrivee_prevue, a.arrivee_reelle) <= ?) AS a_l_heure
             FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ?' . $condT . $condPoint . '
             GROUP BY cle ORDER BY ' . $ordre
        );
        $stmt->execute([self::TOLERANCE_MIN, $entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d'), ...$paramsT, ...$paramsPoint]);
        $out = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $mesures = (int) $r['mesures'];
            $out[] = [
                'cle' => (string) $r['cle'],
                'livraisons' => (int) $r['faits'],
                'echecs' => (int) $r['echecs'],
                'ponctualite_pct' => $mesures > 0 ? round(100 * (int) $r['a_l_heure'] / $mesures, 1) : null,
            ];
        }

        return $out;
    }

    /** @return list<array<string, mixed>> sept entrées, lundi (0) à dimanche (6) */
    private function joursSemaine(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, ?array $filtre): array
    {
        $parJour = [];
        foreach ($this->serie($entrepriseId, $debut, $fin, $filtre, 'WEEKDAY(t.date)', 'cle ASC') as $r) {
            $parJour[(int) $r['cle']] = $r;
        }
        $out = [];
        for ($i = 0; $i < 7; $i++) {
            $out[] = ['jour' => $i] + ($parJour[$i] ?? ['livraisons' => 0, 'echecs' => 0, 'ponctualite_pct' => null]);
        }

        return $out;
    }

    /** @return list<array{motif: string, nombre: int}> */
    private function motifsEchec(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, ?array $filtre): array
    {
        [$condT, $paramsT] = $this->conditionTournee($filtre);
        $condPoint = ($filtre['type'] ?? null) === 'point' ? ' AND a.lieu_id = ?' : '';
        $paramsPoint = $condPoint !== '' ? [$filtre['id']] : [];
        $stmt = $this->pdo->prepare(
            'SELECT COALESCE(NULLIF(TRIM(a.motif_echec), \'\'), \'Non précisé\') AS motif, COUNT(*) AS n
             FROM arrets a JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ? AND a.statut = \'echec\'' . $condT . $condPoint . '
             GROUP BY motif ORDER BY n DESC LIMIT 6'
        );
        $stmt->execute([$entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d'), ...$paramsT, ...$paramsPoint]);

        return array_map(static fn (array $r): array => ['motif' => (string) $r['motif'], 'nombre' => (int) $r['n']], $stmt->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * Dernières livraisons (point) ou dernières tournées (tournée type, chauffeur), les plus récentes d'abord.
     *
     * @param array{type: string, id: string} $filtre
     * @return list<array<string, mixed>>
     */
    private function recents(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, array $filtre): array
    {
        $dates = [$entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d')];
        if ($filtre['type'] === 'point') {
            $stmt = $this->pdo->prepare(
                'SELECT t.date, u.nom AS chauffeur, t.tournee_type_nom AS tournee, a.statut, a.retard_min, a.duree_s, a.motif_echec,
                        a.arrivee_prevue, a.arrivee_reelle
                 FROM arrets a JOIN tournees t ON t.id = a.tournee_id LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id
                 WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ? AND a.lieu_id = ?
                 ORDER BY t.date DESC, a.arrivee_reelle DESC LIMIT 15'
            );
            $stmt->execute([...$dates, $filtre['id']]);

            return array_map(static fn (array $r): array => [
                'date' => (string) $r['date'],
                'chauffeur' => $r['chauffeur'],
                'tournee' => $r['tournee'],
                'statut' => (string) $r['statut'],
                'retard_min' => $r['arrivee_prevue'] !== null && $r['arrivee_reelle'] !== null
                    ? (int) round((strtotime((string) $r['arrivee_reelle']) - strtotime((string) $r['arrivee_prevue'])) / 60)
                    : ($r['retard_min'] !== null ? (int) $r['retard_min'] : null),
                'sur_place_min' => $r['duree_s'] !== null ? (int) round((int) $r['duree_s'] / 60) : null,
                'motif' => $r['motif_echec'],
            ], $stmt->fetchAll(\PDO::FETCH_ASSOC));
        }

        [$cond, $params] = $this->conditionTournee($filtre);
        $stmt = $this->pdo->prepare(
            'SELECT t.id, t.date, u.nom AS chauffeur, t.tournee_type_nom AS tournee, t.depart_reel, t.fin_reelle, t.fin_prevue,
                    t.duree_prevue_s, t.pauses_s, t.distance_m,
                    (SELECT COUNT(*) FROM arrets a WHERE a.tournee_id = t.id AND a.statut = \'fait\') AS faits,
                    (SELECT COUNT(*) FROM arrets a WHERE a.tournee_id = t.id AND a.statut = \'echec\') AS echecs
             FROM tournees t LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id
             WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ?' . $cond . '
             ORDER BY t.date DESC, t.depart_reel DESC LIMIT 15'
        );
        $stmt->execute([...$dates, ...$params]);
        $out = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $d = strtotime((string) ($r['depart_reel'] ?? ''));
            $f = strtotime((string) ($r['fin_reelle'] ?? ''));
            $out[] = [
                'date' => (string) $r['date'],
                'chauffeur' => $r['chauffeur'],
                'tournee' => $r['tournee'],
                'duree_min' => $d !== false && $f !== false && $f > $d ? (int) round(max(0, $f - $d - (int) ($r['pauses_s'] ?? 0)) / 60) : null,
                'ecart_min' => EcartTournee::minutes($r, (int) ($r['pauses_s'] ?? 0)),
                'km' => (int) ($r['distance_m'] ?? 0) > 0 ? round((int) $r['distance_m'] / 1000, 1) : null,
                'livraisons' => (int) $r['faits'],
                'echecs' => (int) $r['echecs'],
            ];
        }

        return $out;
    }

    /**
     * Une ligne par tournée type, chauffeur ou point, triée par activité décroissante.
     *
     * @return list<array<string, mixed>>
     */
    private function classement(string $entrepriseId, string $vue, \DateTimeImmutable $debut, \DateTimeImmutable $fin): array
    {
        [$cleId, $cleNom, $jointure] = match ($vue) {
            'tournees' => ['t.tournee_type_id', 'MAX(t.tournee_type_nom)', ''],
            'chauffeurs' => ['t.chauffeur_id', 'MAX(u.nom)', ' LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id'],
            default => ['a.lieu_id', 'MAX(COALESCE(a.lieu_nom, l.nom))', ' LEFT JOIN lieux l ON l.id = a.lieu_id'],
        };
        $stmt = $this->pdo->prepare(
            'SELECT ' . $cleId . ' AS cle, ' . $cleNom . ' AS nom,
                COUNT(DISTINCT t.id) AS tournees,
                SUM(a.statut = \'fait\') AS faits,
                SUM(a.statut = \'echec\') AS echecs,
                SUM(a.statut = \'fait\' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL) AS mesures,
                SUM(a.statut = \'fait\' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL
                    AND TIMESTAMPDIFF(MINUTE, a.arrivee_prevue, a.arrivee_reelle) <= ?) AS a_l_heure
             FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id' . $jointure . '
             WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ? AND ' . $cleId . ' IS NOT NULL
             GROUP BY ' . $cleId . '
             ORDER BY faits DESC, nom ASC
             LIMIT 200'
        );
        $stmt->execute([self::TOLERANCE_MIN, $entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d')]);
        $out = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $faits = (int) $r['faits'];
            $echecs = (int) $r['echecs'];
            $mesures = (int) $r['mesures'];
            $out[] = [
                'id' => (string) $r['cle'],
                'nom' => trim((string) ($r['nom'] ?? '')) !== '' ? (string) $r['nom'] : 'Sans nom',
                'tournees' => (int) $r['tournees'],
                'livraisons' => $faits,
                'echecs' => $echecs,
                'ponctualite_pct' => $mesures > 0 ? round(100 * (int) $r['a_l_heure'] / $mesures, 1) : null,
                'taux_echec_pct' => ($faits + $echecs) > 0 ? round(100 * $echecs / ($faits + $echecs), 1) : null,
            ];
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $courant
     * @return list<array{titre: string, texte: string}>
     */
    private function recommandations(string $entrepriseId, \DateTimeImmutable $debut, \DateTimeImmutable $fin, array $courant): array
    {
        $reco = [];
        if ($courant['tournees'] === 0) {
            return $reco;
        }
        $pire = null;
        foreach ($this->parType($entrepriseId, $debut, $fin) as $type) {
            if ($type['tournees'] >= 2 && $type['ecart_min'] !== null && $type['ecart_min'] >= self::SEUIL_DEPASSEMENT_MIN
                && ($pire === null || $type['ecart_min'] > $pire['ecart_min'])) {
                $pire = $type;
            }
        }
        if ($pire !== null) {
            $reco[] = [
                'titre' => 'Prévoir plus de temps : ' . $pire['nom'],
                'texte' => sprintf(
                    'Cette tournée finit en moyenne %d min après la prévision (%d tournées). Allégez-la ou avancez le départ.',
                    (int) round($pire['ecart_min']),
                    $pire['tournees']
                ),
            ];
        }

        $stmt = $this->pdo->prepare(
            'SELECT COALESCE(a.lieu_nom, l.nom, \'Point supprimé\') AS nom, COUNT(*) AS n
             FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id
             LEFT JOIN lieux l ON l.id = a.lieu_id
             WHERE t.entreprise_id = ? AND t.statut = \'terminee\' AND t.date BETWEEN ? AND ? AND a.statut = \'echec\'
             GROUP BY COALESCE(a.lieu_nom, l.nom, \'Point supprimé\')
             HAVING n >= 2
             ORDER BY n DESC LIMIT 1'
        );
        $stmt->execute([$entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d')]);
        $point = $stmt->fetch(\PDO::FETCH_ASSOC);
        if (is_array($point)) {
            $reco[] = [
                'titre' => 'Point en échec répété : ' . $point['nom'],
                'texte' => sprintf('%d livraisons échouées sur la période. Vérifiez l\'adresse, les horaires ou le contact sur place.', (int) $point['n']),
            ];
        }

        if ($courant['ponctualite_pct'] !== null && $courant['ponctualite_pct'] < 80.0) {
            $reco[] = [
                'titre' => 'Ponctualité à améliorer',
                'texte' => sprintf('Seulement %s %% des arrivées sont à l\'heure (tolérance %d min). Revoyez les durées d\'arrêt ou l\'heure de départ.', rtrim(rtrim(number_format((float) $courant['ponctualite_pct'], 1, ',', ''), '0'), ','), self::TOLERANCE_MIN),
            ];
        }

        return $reco;
    }

    /** Nombre de jours entre la plus ancienne tournée terminée et aujourd'hui (0 sans historique). */
    private function joursHistorique(string $entrepriseId): int
    {
        $stmt = $this->pdo->prepare('SELECT MIN(date) FROM tournees WHERE entreprise_id = ? AND statut = \'terminee\'');
        $stmt->execute([$entrepriseId]);
        $min = $stmt->fetchColumn();
        if (!is_string($min) || $min === '') {
            return 0;
        }

        return max(0, (int) (new \DateTimeImmutable('today'))->diff(new \DateTimeImmutable($min))->days);
    }
}
