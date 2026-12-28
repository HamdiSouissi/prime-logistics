<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Support\CouleursTournees;

/**
 * V1.3.x — Historique de l'encadrement : tournées réalisées et affectations non faites
 * d'une période, avec filtres. Pensé pour peu de requêtes (pas de N+1) :
 * 1 requête tournées + 1 requête compteurs d'arrêts + 1 requête pauses
 * + 1 requête affectations non faites.
 */
final class HistoriqueRepository extends Repository
{
    /**
     * Tournées d'une période.
     *
     * @param array{du: string, au: string, chauffeur_id?: ?string, tournee_type_id?: ?string, ponctuelles?: bool, rouvertes?: bool, recherche?: ?string} $f
     * @return list<array<string, mixed>>
     */
    public function tournees(array $f): array
    {
        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'COALESCE(tt.couleur, tta.couleur)' : 'NULL';
        $sql = "SELECT t.id, t.date, t.chauffeur_id, t.affectation_id, t.depart_reel, t.fin_reelle, t.rouverte_le,
                       t.statut, t.incomplete,
                       t.distance_m, t.distance_prevue_m, t.conduite_s, t.sur_place_s, t.pauses_s,
                       t.duree_prevue_s, t.fin_prevue,
                       COALESCE(t.depart_prevu, a.depart_prevu) AS depart_prevu,
                       u.nom AS chauffeur_nom,
                       COALESCE(tt.id, tta.id, t.tournee_type_id) AS tournee_type_id,
                       COALESCE(tt.nom, tta.nom, t.tournee_type_nom, 'Tournée') AS tournee_type_nom,
                       {$colCouleur} AS tournee_type_couleur,
                       COALESCE(tt.ponctuelle, tta.ponctuelle, 0) AS ponctuelle
                FROM tournees t
                LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
                LEFT JOIN affectations a ON a.id = t.affectation_id AND a.entreprise_id = t.entreprise_id
                LEFT JOIN tournees_types tt ON tt.id = t.tournee_type_id AND tt.entreprise_id = t.entreprise_id
                LEFT JOIN tournees_types tta ON tta.id = a.tournee_type_id AND tta.entreprise_id = t.entreprise_id
                WHERE t.entreprise_id = ? AND t.date >= ? AND t.date <= ?";
        $params = [$this->entreprise(), $f['du'], $f['au']];
        if (!empty($f['chauffeur_id'])) {
            $sql .= ' AND t.chauffeur_id = ?';
            $params[] = $f['chauffeur_id'];
        }
        if (!empty($f['ponctuelles'])) {
            $sql .= ' AND COALESCE(tt.ponctuelle, tta.ponctuelle, 0) = 1';
        } elseif (!empty($f['tournee_type_id'])) {
            $sql .= ' AND COALESCE(tt.id, tta.id, t.tournee_type_id) = ?';
            $params[] = $f['tournee_type_id'];
        }
        if (!empty($f['rouvertes'])) {
            $sql .= ' AND t.rouverte_le IS NOT NULL';
        }
        if (!empty($f['recherche'])) {
            $sql .= " AND EXISTS (SELECT 1 FROM arrets ar
                         LEFT JOIN lieux l ON l.id = ar.lieu_id AND l.entreprise_id = ar.entreprise_id
                         WHERE ar.entreprise_id = t.entreprise_id AND ar.tournee_id = t.id
                           AND COALESCE(l.nom, ar.lieu_nom, '') LIKE ?)";
            $params[] = '%' . self::echapperLike((string) $f['recherche']) . '%';
        }

        return $this->fetchAll($sql . ' ORDER BY t.date DESC, t.depart_reel DESC LIMIT 5000', $params);
    }

    /**
     * Affectations « non faites » d'une période (aucune tournée réalisée).
     *
     * @param array{du: string, au: string, chauffeur_id?: ?string, tournee_type_id?: ?string, ponctuelles?: bool, recherche?: ?string} $f
     * @return list<array<string, mixed>>
     */
    public function nonFaites(array $f): array
    {
        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'tt.couleur' : 'NULL';
        $sql = "SELECT a.id, a.date, a.chauffeur_id, a.depart_prevu, a.tournee_type_id,
                       u.nom AS chauffeur_nom, tt.nom AS tournee_type_nom, {$colCouleur} AS tournee_type_couleur, tt.ponctuelle,
                       (SELECT COUNT(*) FROM tournees_types_lieux ttl
                         WHERE ttl.tournee_type_id = a.tournee_type_id AND ttl.archive = 0) AS points
                FROM affectations a
                JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
                LEFT JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
                WHERE a.entreprise_id = ? AND a.statut = 'non_faite' AND a.date >= ? AND a.date <= ?
                  AND NOT EXISTS (SELECT 1 FROM tournees t WHERE t.entreprise_id = a.entreprise_id AND t.affectation_id = a.id)";
        $params = [$this->entreprise(), $f['du'], $f['au']];
        if (!empty($f['chauffeur_id'])) {
            $sql .= ' AND a.chauffeur_id = ?';
            $params[] = $f['chauffeur_id'];
        }
        if (!empty($f['ponctuelles'])) {
            $sql .= ' AND tt.ponctuelle = 1';
        } elseif (!empty($f['tournee_type_id'])) {
            $sql .= ' AND a.tournee_type_id = ?';
            $params[] = $f['tournee_type_id'];
        }
        if (!empty($f['recherche'])) {
            $sql .= " AND EXISTS (SELECT 1 FROM tournees_types_lieux ttl2
                         JOIN lieux l2 ON l2.id = ttl2.lieu_id AND l2.entreprise_id = a.entreprise_id
                         WHERE ttl2.tournee_type_id = a.tournee_type_id AND l2.nom LIKE ?)";
            $params[] = '%' . self::echapperLike((string) $f['recherche']) . '%';
        }

        return $this->fetchAll($sql . ' ORDER BY a.date DESC LIMIT 2000', $params);
    }

    /**
     * Compteurs d'arrêts par tournée : [tournee_id => [statut => total]].
     *
     * @param list<string> $ids
     * @return array<string, array<string, int>>
     */
    public function compteurs(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $resultat = [];
        foreach (array_chunk($ids, 500) as $lot) {
            $marques = implode(', ', array_fill(0, count($lot), '?'));
            foreach ($this->fetchAll(
                "SELECT tournee_id, statut, COUNT(*) AS total FROM arrets
                 WHERE entreprise_id = ? AND tournee_id IN ($marques)
                 GROUP BY tournee_id, statut",
                [$this->entreprise(), ...$lot]
            ) as $ligne) {
                $resultat[(string) $ligne['tournee_id']][(string) $ligne['statut']] = (int) $ligne['total'];
            }
        }

        return $resultat;
    }

    /**
     * Pauses par tournée : [tournee_id => ['terminees_s' => int, 'en_cours' => ?string]].
     *
     * @param list<string> $ids
     * @return array<string, array{terminees_s: int, en_cours: ?string}>
     */
    public function pauses(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $resultat = [];
        foreach (array_chunk($ids, 500) as $lot) {
            $marques = implode(', ', array_fill(0, count($lot), '?'));
            foreach ($this->fetchAll(
                "SELECT tournee_id, debut, fin, duree_s FROM pauses
                 WHERE entreprise_id = ? AND tournee_id IN ($marques)",
                [$this->entreprise(), ...$lot]
            ) as $pause) {
                $id = (string) $pause['tournee_id'];
                $resultat[$id] ??= ['terminees_s' => 0, 'en_cours' => null];
                if ($pause['fin'] === null) {
                    $resultat[$id]['en_cours'] = (string) $pause['debut'];
                    continue;
                }
                $duree = (int) $pause['duree_s'];
                if ($duree <= 0) {
                    $duree = max(0, (int) strtotime((string) $pause['fin']) - (int) strtotime((string) $pause['debut']));
                }
                $resultat[$id]['terminees_s'] += $duree;
            }
        }

        return $resultat;
    }

    /** Une tournée avec ses jointures (détail). */
    public function tournee(string $id): ?array
    {
        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'COALESCE(tt.couleur, tta.couleur)' : 'NULL';
        $rows = $this->fetchAll(
            "SELECT t.*, COALESCE(t.depart_prevu, a.depart_prevu) AS depart_prevu_calc,
                    u.nom AS chauffeur_nom, ur.nom AS rouverte_par_nom,
                    COALESCE(tt.nom, tta.nom, t.tournee_type_nom, 'Tournée') AS tournee_type_nom_calc,
                    {$colCouleur} AS tournee_type_couleur,
                    COALESCE(tt.ponctuelle, tta.ponctuelle, 0) AS ponctuelle
             FROM tournees t
             LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
             LEFT JOIN utilisateurs ur ON ur.id = t.rouverte_par AND ur.entreprise_id = t.entreprise_id
             LEFT JOIN affectations a ON a.id = t.affectation_id AND a.entreprise_id = t.entreprise_id
             LEFT JOIN tournees_types tt ON tt.id = t.tournee_type_id AND tt.entreprise_id = t.entreprise_id
             LEFT JOIN tournees_types tta ON tta.id = a.tournee_type_id AND tta.entreprise_id = t.entreprise_id
             WHERE t.entreprise_id = ? AND t.id = ?",
            [$this->entreprise(), $id]
        );

        return $rows[0] ?? null;
    }

    /** Une affectation non faite avec ses points prévus (détail). */
    public function affectationNonFaite(string $id): ?array
    {
        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'tt.couleur' : 'NULL';
        $affectation = $this->fetchOne(
            "SELECT a.*, u.nom AS chauffeur_nom, tt.nom AS tournee_type_nom, {$colCouleur} AS tournee_type_couleur, tt.ponctuelle
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             LEFT JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.id = ?",
            [$this->entreprise(), $id]
        );
        if ($affectation === null) {
            return null;
        }
        $effectifs = (new PointsAffectationRepository($this->pdo, $this->entreprise()))->lieuxEffectifs([$affectation])[(string) $affectation['id']] ?? [];
        $affectation['lieux'] = array_values(array_map(static fn (array $l, int $i): array => [
            'position' => $i,
            'id' => (string) $l['id'],
            'nom' => (string) $l['nom'],
            'adresse' => $l['adresse'] ?? null,
            'lat' => $l['lat'] ?? null,
            'lng' => $l['lng'] ?? null,
            'type' => $l['type'] ?? null,
            'enseigne' => $l['enseigne'] ?? null,
        ], $effectifs, array_keys($effectifs)));

        return $affectation;
    }

    /**
     * Listes des filtres : chauffeurs (actifs ou ayant une tournée) et tournées types non ponctuelles.
     *
     * @return array{chauffeurs: list<array{id: string, nom: string}>, tournees: list<array{id: string, nom: string}>}
     */
    public function listesFiltres(): array
    {
        $chauffeurs = $this->fetchAll(
            "SELECT id, nom FROM utilisateurs WHERE entreprise_id = ? AND role = 'chauffeur' ORDER BY actif DESC, nom",
            [$this->entreprise()]
        );
        $tournees = $this->fetchAll(
            'SELECT id, nom FROM tournees_types WHERE entreprise_id = ? AND ponctuelle = 0 ORDER BY nom',
            [$this->entreprise()]
        );

        return [
            'chauffeurs' => array_map(static fn (array $r): array => ['id' => (string) $r['id'], 'nom' => (string) $r['nom']], $chauffeurs),
            'tournees' => array_map(static fn (array $r): array => ['id' => (string) $r['id'], 'nom' => (string) $r['nom']], $tournees),
        ];
    }

    private static function echapperLike(string $texte): string
    {
        return addcslashes(mb_substr(trim($texte), 0, 60), '%_\\');
    }
}
