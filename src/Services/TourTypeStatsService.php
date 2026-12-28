<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\CouleursTournees;

/**
 * Statistiques et estimation de durée des tournées types (V1.3 Lot C).
 * Action en lecture `tourtypes.stats` (admin et dispatcher uniquement).
 */
final class TourTypeStatsService
{
    private const JOURS_COURTS = [1 => 'Lun', 2 => 'Mar', 3 => 'Mer', 4 => 'Jeu', 5 => 'Ven', 6 => 'Sam', 7 => 'Dim'];
    private const FACTEUR_DETOUR = 1.3;
    private const VITESSE_URBAINE_KMH = 25.0;

    /** @var array<string, array<string, mixed>> */
    private array $entreprisesCache = [];

    public function __construct(private readonly \PDO $pdo)
    {
    }

    /**
     * Calcule pour chaque tournée type de l'entreprise : points actifs/sautés,
     * jours habituels, chauffeurs habituels (2 max), durée estimée et source.
     *
     * @return list<array<string, mixed>>
     */
    public function calculer(string $entrepriseId): array
    {
        $entreprise = $this->entreprise($entrepriseId);
        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'couleur' : 'NULL AS couleur';
        $typesStmt = $this->pdo->prepare(
            "SELECT id, nom, {$colCouleur} FROM tournees_types WHERE entreprise_id = ? AND ponctuelle = 0 ORDER BY nom ASC"
        );
        $typesStmt->execute([$entrepriseId]);
        $types = $typesStmt->fetchAll(\PDO::FETCH_ASSOC);
        if ($types === []) {
            return [];
        }

        $comptes = $this->comptesPoints($entrepriseId);
        $joursMap = $this->joursHabituelsParType($entrepriseId);
        $chauffeursMap = $this->chauffeursHabituelsParType($entrepriseId);
        $actifsMap = $this->pointsActifsOrdonnes($entrepriseId);
        $historiqueMap = $this->dureesHistoriquesParType($entrepriseId);

        $out = [];
        foreach ($types as $type) {
            $id = (string) $type['id'];
            $actifs = (int) ($comptes[$id]['actifs'] ?? 0);
            $sautes = (int) ($comptes[$id]['sautes'] ?? 0);
            $joursIso = $joursMap[$id] ?? [];
            $joursLabels = array_values(array_map(static fn (int $j): string => self::JOURS_COURTS[$j], $joursIso));

            $estimation = $this->estimerDuree($entreprise, $actifsMap[$id] ?? [], $historiqueMap[$id] ?? []);

            $out[] = [
                'id' => $id,
                'nom' => (string) $type['nom'],
                'couleur' => isset($type['couleur']) && is_string($type['couleur']) && $type['couleur'] !== '' ? (string) $type['couleur'] : null,
                'points_actifs' => $actifs,
                'points_sautes' => $sautes,
                'jours_habituels' => $joursLabels,
                'jours_habituels_texte' => $this->formaterJours($joursIso),
                'chauffeurs_habituels' => $chauffeursMap[$id] ?? [],
                'duree_estimee_s' => $estimation['duree_s'],
                'source' => $estimation['source'],
            ];
        }

        return $out;
    }

    /**
     * Durées estimées de plusieurs tournées types en 2 requêtes SQL groupées (+ entreprise mémorisée).
     *
     * @param list<string> $tourTypeIds
     * @return array<string, int>
     */
    public function dureesEstimeesTourneesTypes(string $entrepriseId, array $tourTypeIds): array
    {
        $ids = array_values(array_unique(array_filter(
            array_map(static fn (mixed $v): string => is_string($v) ? trim($v) : (string) $v, $tourTypeIds),
            static fn (string $v): bool => $v !== ''
        )));
        if ($ids === []) {
            return [];
        }

        $entreprise = $this->entreprise($entrepriseId);
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $params = array_merge([$entrepriseId], $ids);

        $histStmt = $this->pdo->prepare(
            "SELECT tournee_type_id, TIMESTAMPDIFF(SECOND, depart_reel, fin_reelle) AS duree_s
             FROM tournees
             WHERE entreprise_id = ?
               AND tournee_type_id IN ($placeholders)
               AND depart_reel IS NOT NULL
               AND fin_reelle IS NOT NULL
               AND fin_reelle > depart_reel
             ORDER BY tournee_type_id, date DESC, fin_reelle DESC"
        );
        $histStmt->execute($params);
        $histParType = [];
        foreach ($histStmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $tid = (string) $row['tournee_type_id'];
            $s = (int) $row['duree_s'];
            if ($s <= 0) {
                continue;
            }
            if (!isset($histParType[$tid])) {
                $histParType[$tid] = [];
            }
            if (count($histParType[$tid]) < 4) {
                $histParType[$tid][] = $s;
            }
        }

        $ptsStmt = $this->pdo->prepare(
            "SELECT ttl.tournee_type_id, l.lat, l.lng, l.type
             FROM tournees_types_lieux ttl
             JOIN tournees_types tt ON tt.id = ttl.tournee_type_id
             JOIN lieux l ON l.id = ttl.lieu_id AND l.entreprise_id = tt.entreprise_id
             WHERE tt.entreprise_id = ?
               AND ttl.tournee_type_id IN ($placeholders)
               AND ttl.archive = 0
               AND l.archive = 0
             ORDER BY ttl.tournee_type_id, ttl.position ASC"
        );
        $ptsStmt->execute($params);
        $pointsParType = [];
        foreach ($ptsStmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $pointsParType[(string) $row['tournee_type_id']][] = [
                'lat' => (float) $row['lat'],
                'lng' => (float) $row['lng'],
                'type' => (string) $row['type'],
            ];
        }

        $out = [];
        foreach ($ids as $tid) {
            $out[$tid] = $this->estimerDuree($entreprise, $pointsParType[$tid] ?? [], $histParType[$tid] ?? [])['duree_s'];
        }

        return $out;
    }

    /**
     * Durée estimée d'une tournée type (régulière ou ponctuelle / libre), en secondes.
     * Utilise l'historique des 4 dernières tournées si disponible, sinon durées d'arrêt + conduite.
     */
    public function dureeEstimeeTourneeType(string $entrepriseId, string $tourTypeId): int
    {
        if ($tourTypeId === '') {
            return 0;
        }

        return $this->dureesEstimeesTourneesTypes($entrepriseId, [$tourTypeId])[$tourTypeId] ?? 0;
    }

    /**
     * Durée estimée d'une liste ordonnée de points (tournée libre non encore enregistrée), en secondes.
     *
     * @param list<string> $pointIds
     */
    public function dureeEstimeePoints(string $entrepriseId, array $pointIds): int
    {
        if ($pointIds === []) {
            return 0;
        }
        $entreprise = $this->entreprise($entrepriseId);
        $placeHolders = implode(',', array_fill(0, count($pointIds), '?'));
        $stmt = $this->pdo->prepare(
            "SELECT id, lat, lng, type
             FROM lieux
             WHERE entreprise_id = ? AND archive = 0 AND id IN ($placeHolders)"
        );
        $stmt->execute(array_merge([$entrepriseId], array_values($pointIds)));
        $byId = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $byId[(string) $row['id']] = [
                'lat' => (float) $row['lat'],
                'lng' => (float) $row['lng'],
                'type' => (string) $row['type'],
            ];
        }

        $points = [];
        foreach ($pointIds as $pid) {
            if (isset($byId[$pid])) {
                $points[] = $byId[$pid];
            }
        }

        return $this->estimerDuree($entreprise, $points, [])['duree_s'];
    }

    /**
     * V1.6 (M8) — Durées estimées par affectation en tenant compte des points réels (affectations_points).
     * Pour une affectation sans écart, réutilise la durée estimée de sa tournée type (historique compris).
     *
     * @param list<array<string, mixed>> $affectations
     * @return array<string, int> par affectation_id
     */
    public function dureesEstimeesAffectations(string $entrepriseId, array $affectations): array
    {
        if ($affectations === []) {
            return [];
        }
        $ttIds = array_map(static fn (array $r): string => (string) $r['tournee_type_id'], $affectations);
        $baseDurees = $this->dureesEstimeesTourneesTypes($entrepriseId, $ttIds);
        $ptsRepo = new \PrimeLogistics\Repositories\PointsAffectationRepository($this->pdo, $entrepriseId);
        if (!$ptsRepo->tablePresente()) {
            $out = [];
            foreach ($affectations as $a) {
                $out[(string) $a['id']] = $baseDurees[(string) $a['tournee_type_id']] ?? 0;
            }

            return $out;
        }
        $affIds = array_map(static fn (array $a): string => (string) $a['id'], $affectations);
        $marques = implode(', ', array_fill(0, count($affIds), '?'));
        $st = $this->pdo->prepare("SELECT DISTINCT affectation_id FROM affectations_points WHERE affectation_id IN ($marques)");
        $st->execute($affIds);
        $avecEcarts = array_fill_keys(array_map('strval', $st->fetchAll(\PDO::FETCH_COLUMN)), true);
        if ($avecEcarts === []) {
            $out = [];
            foreach ($affectations as $a) {
                $out[(string) $a['id']] = $baseDurees[(string) $a['tournee_type_id']] ?? 0;
            }

            return $out;
        }
        $aRecalculer = array_values(array_filter($affectations, static fn (array $a): bool => isset($avecEcarts[(string) $a['id']])));
        $effectifs = $ptsRepo->lieuxEffectifs($aRecalculer);
        $entreprise = $this->entreprise($entrepriseId);
        $out = [];
        foreach ($affectations as $a) {
            $aid = (string) $a['id'];
            if (!isset($avecEcarts[$aid])) {
                $out[$aid] = $baseDurees[(string) $a['tournee_type_id']] ?? 0;
                continue;
            }
            $pts = array_map(static fn (array $l): array => [
                'lat' => $l['lat'] !== null ? (float) $l['lat'] : null,
                'lng' => $l['lng'] !== null ? (float) $l['lng'] : null,
                'type' => (string) ($l['type'] ?? 'magasin'),
            ], $effectifs[$aid] ?? []);
            $out[$aid] = $this->estimerDuree($entreprise, $pts, [])['duree_s'];
        }

        return $out;
    }

    private function entreprise(string $entrepriseId): array
    {
        if (isset($this->entreprisesCache[$entrepriseId])) {
            return $this->entreprisesCache[$entrepriseId];
        }
        $stmt = $this->pdo->prepare(
            'SELECT depot_lat, depot_lng, duree_magasin_min, duree_boutique_min
             FROM entreprises WHERE id = ? LIMIT 1'
        );
        $stmt->execute([$entrepriseId]);
        $row = $stmt->fetch(\PDO::FETCH_ASSOC);

        $data = $row !== false ? $row : [
            'depot_lat' => null,
            'depot_lng' => null,
            'duree_magasin_min' => 20,
            'duree_boutique_min' => 10,
        ];
        $this->entreprisesCache[$entrepriseId] = $data;

        return $data;
    }

    /** @return array<string, array{actifs: int, sautes: int}> */
    private function comptesPoints(string $entrepriseId): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT tt.id,
                    SUM(CASE WHEN ttl.archive = 0 AND l.id IS NOT NULL THEN 1 ELSE 0 END) AS actifs,
                    SUM(CASE WHEN ttl.archive = 1 AND l.id IS NOT NULL THEN 1 ELSE 0 END) AS sautes
             FROM tournees_types tt
             LEFT JOIN tournees_types_lieux ttl ON ttl.tournee_type_id = tt.id
             LEFT JOIN lieux l ON l.id = ttl.lieu_id AND l.entreprise_id = tt.entreprise_id AND l.archive = 0
             WHERE tt.entreprise_id = ?
             GROUP BY tt.id'
        );
        $stmt->execute([$entrepriseId]);
        $map = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $map[(string) $row['id']] = [
                'actifs' => (int) ($row['actifs'] ?? 0),
                'sautes' => (int) ($row['sautes'] ?? 0),
            ];
        }

        return $map;
    }

    /** @return array<string, list<int>> */
    private function joursHabituelsParType(string $entrepriseId): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT tournee_type_id, (WEEKDAY(date) + 1) AS jour_iso, COUNT(*) AS nb
             FROM affectations
             WHERE entreprise_id = ?
               AND date >= DATE_SUB(CURDATE(), INTERVAL 28 DAY)
               AND date <= DATE_ADD(CURDATE(), INTERVAL 6 DAY)
             GROUP BY tournee_type_id, jour_iso
             HAVING nb >= 2
             ORDER BY tournee_type_id, jour_iso ASC'
        );
        $stmt->execute([$entrepriseId]);
        $map = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $tid = (string) $row['tournee_type_id'];
            $jour = (int) $row['jour_iso'];
            if (isset(self::JOURS_COURTS[$jour])) {
                $map[$tid][] = $jour;
            }
        }

        return $map;
    }

    /** @param list<int> $joursIso */
    private function formaterJours(array $joursIso): string
    {
        if ($joursIso === []) {
            return '';
        }
        $n = count($joursIso);
        if ($n >= 3) {
            $consecutifs = true;
            for ($i = 1; $i < $n; $i++) {
                if ($joursIso[$i] !== $joursIso[$i - 1] + 1) {
                    $consecutifs = false;
                    break;
                }
            }
            if ($consecutifs) {
                return self::JOURS_COURTS[$joursIso[0]] . ' → ' . self::JOURS_COURTS[$joursIso[$n - 1]];
            }
        }

        return implode(' · ', array_map(static fn (int $j): string => self::JOURS_COURTS[$j], $joursIso));
    }

    /** @return array<string, list<array{id: string, nom: string}>> */
    private function chauffeursHabituelsParType(string $entrepriseId): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT a.tournee_type_id, u.id AS chauffeur_id, u.nom AS chauffeur_nom,
                    COUNT(*) AS nb, MAX(a.date) AS derniere_date
             FROM affectations a
             JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ?
               AND a.date >= DATE_SUB(CURDATE(), INTERVAL 28 DAY)
               AND a.date <= DATE_ADD(CURDATE(), INTERVAL 6 DAY)
             GROUP BY a.tournee_type_id, u.id, u.nom
             ORDER BY a.tournee_type_id, nb DESC, derniere_date DESC, u.nom ASC'
        );
        $stmt->execute([$entrepriseId]);
        $map = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $tid = (string) $row['tournee_type_id'];
            $liste = $map[$tid] ?? [];
            if (count($liste) < 2) {
                $liste[] = [
                    'id' => (string) $row['chauffeur_id'],
                    'nom' => (string) $row['chauffeur_nom'],
                ];
                $map[$tid] = $liste;
            }
        }

        return $map;
    }

    /** @return array<string, list<array{lat: float, lng: float, type: string}>> */
    private function pointsActifsOrdonnes(string $entrepriseId): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT tt.id AS tournee_type_id, l.lat, l.lng, l.type
             FROM tournees_types tt
             JOIN tournees_types_lieux ttl ON ttl.tournee_type_id = tt.id
             JOIN lieux l ON l.id = ttl.lieu_id AND l.entreprise_id = tt.entreprise_id
             WHERE tt.entreprise_id = ? AND ttl.archive = 0 AND l.archive = 0
             ORDER BY tt.id, ttl.position ASC'
        );
        $stmt->execute([$entrepriseId]);
        $map = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $map[(string) $row['tournee_type_id']][] = [
                'lat' => (float) $row['lat'],
                'lng' => (float) $row['lng'],
                'type' => (string) $row['type'],
            ];
        }

        return $map;
    }

    /**
     * Charge en une seule requête les 4 dernières durées réelles par tournée type (évite le N+1).
     *
     * @return array<string, list<int>>
     */
    private function dureesHistoriquesParType(string $entrepriseId): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT tournee_type_id, TIMESTAMPDIFF(SECOND, depart_reel, fin_reelle) AS duree_s
             FROM tournees
             WHERE entreprise_id = ?
               AND tournee_type_id IS NOT NULL
               AND depart_reel IS NOT NULL
               AND fin_reelle IS NOT NULL
               AND fin_reelle > depart_reel
             ORDER BY tournee_type_id, date DESC, fin_reelle DESC'
        );
        $stmt->execute([$entrepriseId]);
        $map = [];
        foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $tid = (string) $row['tournee_type_id'];
            $dureeS = (int) $row['duree_s'];
            if ($dureeS <= 0) {
                continue;
            }
            if (!isset($map[$tid])) {
                $map[$tid] = [];
            }
            if (count($map[$tid]) < 4) {
                $map[$tid][] = $dureeS;
            }
        }

        return $map;
    }

    /**
     * Moyenne des 4 dernières tournées réelles terminées ; sinon calcul
     * (durées sur place + trajets dépôt → points → dépôt × 1,3 à 25 km/h).
     *
     * @param list<array{lat: float, lng: float, type: string}> $points
     * @param list<int> $hist
     * @return array{duree_s: int, source: string}
     */
    private function estimerDuree(array $entreprise, array $points, array $hist): array
    {
        if ($hist !== []) {
            return [
                'duree_s' => (int) round(array_sum($hist) / count($hist)),
                'source' => 'historique',
            ];
        }

        if ($points === []) {
            return ['duree_s' => 0, 'source' => 'calcul'];
        }

        $magasinS = max(1, (int) ($entreprise['duree_magasin_min'] ?? 20)) * 60;
        $boutiqueS = max(1, (int) ($entreprise['duree_boutique_min'] ?? 10)) * 60;
        $surPlaceS = 0;
        foreach ($points as $point) {
            $surPlaceS += $point['type'] === 'boutique' ? $boutiqueS : $magasinS;
        }

        $distanceM = 0.0;
        $depotLat = $entreprise['depot_lat'] !== null ? (float) $entreprise['depot_lat'] : null;
        $depotLng = $entreprise['depot_lng'] !== null ? (float) $entreprise['depot_lng'] : null;
        if ($depotLat !== null && $depotLng !== null) {
            $distanceM += AddressSearchService::distanceMeters($depotLat, $depotLng, $points[0]['lat'], $points[0]['lng']);
            for ($i = 1, $n = count($points); $i < $n; $i++) {
                $distanceM += AddressSearchService::distanceMeters(
                    $points[$i - 1]['lat'],
                    $points[$i - 1]['lng'],
                    $points[$i]['lat'],
                    $points[$i]['lng']
                );
            }
            $last = $points[count($points) - 1];
            $distanceM += AddressSearchService::distanceMeters($last['lat'], $last['lng'], $depotLat, $depotLng);
        } else {
            for ($i = 1, $n = count($points); $i < $n; $i++) {
                $distanceM += AddressSearchService::distanceMeters(
                    $points[$i - 1]['lat'],
                    $points[$i - 1]['lng'],
                    $points[$i]['lat'],
                    $points[$i]['lng']
                );
            }
        }

        $distanceKm = ($distanceM / 1000.0) * self::FACTEUR_DETOUR;
        $conduiteS = (int) round(($distanceKm / self::VITESSE_URBAINE_KMH) * 3600.0);

        return [
            'duree_s' => $surPlaceS + $conduiteS,
            'source' => 'calcul',
        ];
    }
}
