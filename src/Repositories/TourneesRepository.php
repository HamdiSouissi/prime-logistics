<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Support\CouleursTournees;

/**
 * Tournées réalisées (reconstruites depuis les événements terrain, M3/M5).
 * Le champ `date` est un DATE (un jour), pas un instant.
 */
final class TourneesRepository extends Repository
{
    public function find(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM tournees WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    /** Crée la tournée si absente (UUID fourni par le téléphone). */
    public function ensure(string $id, string $date, ?string $chauffeurId, ?string $affectationId): void
    {
        if ($this->find($id) !== null) {
            return;
        }
        if (self::uuidPris($this->pdo, 'tournees', $id)) {
            throw new IdentifiantPrisException('Identifiant de tournée indisponible.');
        }
        $this->run(
            'INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, date, activite)
             VALUES (?, ?, ?, ?, ?, (SELECT activite FROM entreprises WHERE id = ?))',
            [$id, $this->entreprise(), $chauffeurId, $affectationId, $date, $this->entreprise()]
        );
    }

    /**
     * Reprise d'une tournée du téléphone (V1.2 M6). Renvoie false si elle existe déjà (rejeu sans doublon).
     *
     * @param array{depart_reel: ?string, fin_reelle: ?string, conduite_s: ?int, sur_place_s: ?int, pauses_s: ?int} $temps
     */
    public function importer(string $id, string $date, string $chauffeurId, ?string $tourneeTypeId, ?string $tourneeTypeNom, array $temps): bool
    {
        if ($this->find($id) !== null) {
            return false;
        }
        // Statut initial déduit de l'historique importé (source de vérité : tournees.statut).
        $statut = $temps['fin_reelle'] !== null ? 'terminee' : ($temps['depart_reel'] !== null ? 'en_cours' : 'planifiee');
        $this->run(
            'INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date,
                                   statut, depart_reel, fin_reelle, conduite_s, sur_place_s, pauses_s, activite)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT activite FROM entreprises WHERE id = ?))',
            [
                $id, $this->entreprise(), $chauffeurId, $tourneeTypeId, $tourneeTypeNom, $date,
                $statut, $temps['depart_reel'], $temps['fin_reelle'], $temps['conduite_s'], $temps['sur_place_s'], $temps['pauses_s'],
                $this->entreprise(),
            ]
        );

        return true;
    }

    public function setStatut(string $id, array $fields): void
    {
        $allowed = ['depart_reel', 'fin_reelle', 'distance_m', 'conduite_s', 'sur_place_s', 'pauses_s', 'retour_depot',
            // V1.3 suivi en direct : prévisions du plan + dernière position (effacée à la fin).
            'duree_prevue_s', 'distance_prevue_m', 'fin_prevue', 'derniere_lat', 'derniere_lng', 'derniere_position_le',
            // V1.3.x : réouverture d'une tournée terminée (admin / dispatcher).
            'rouverte_le', 'rouverte_par'];
        $sets = [];
        $params = [];
        foreach ($allowed as $column) {
            if (array_key_exists($column, $fields)) {
                $sets[] = $column . ' = ?';
                $params[] = $fields[$column];
            }
        }
        if ($sets === []) {
            return;
        }
        $this->run(
            'UPDATE tournees SET ' . implode(', ', $sets) . ' WHERE entreprise_id = ? AND id = ?',
            [...$params, $this->entreprise(), $id]
        );
    }

    /**
     * Nom affiché d'une tournée (alias `t`), la même règle partout : une tournée planifiée
     * ne porte que son affectation, pas `tournee_type_id`.
     */
    public const SQL_NOM = "COALESCE(
        (SELECT n1.nom FROM tournees_types n1 WHERE n1.id = t.tournee_type_id AND n1.entreprise_id = t.entreprise_id),
        (SELECT n2.nom FROM affectations an JOIN tournees_types n2 ON n2.id = an.tournee_type_id AND n2.entreprise_id = an.entreprise_id
          WHERE an.id = t.affectation_id AND an.entreprise_id = t.entreprise_id),
        t.tournee_type_nom, 'Tournée libre')";

    /** Couleur affichée d'une tournée (alias `t`), même résolution que SQL_NOM. */
    public const SQL_COULEUR = "COALESCE(
        (SELECT c1.couleur FROM tournees_types c1 WHERE c1.id = t.tournee_type_id AND c1.entreprise_id = t.entreprise_id),
        (SELECT c2.couleur FROM affectations ac JOIN tournees_types c2 ON c2.id = ac.tournee_type_id AND c2.entreprise_id = ac.entreprise_id
          WHERE ac.id = t.affectation_id AND ac.entreprise_id = t.entreprise_id))";

    /** Tournées d'un jour précis (V1.3 suivi en direct), avec nom et téléphone du chauffeur. */
    public function duJour(string $date): array
    {
        $sqlCouleur = CouleursTournees::colonnePresente($this->pdo) ? self::SQL_COULEUR : 'NULL';
        return $this->fetchAll(
            'SELECT t.*, ' . self::SQL_NOM . ' AS nom_affiche, ' . $sqlCouleur . ' AS tournee_type_couleur, u.nom AS chauffeur_nom, u.telephone AS chauffeur_telephone
             FROM tournees t
             LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
             WHERE t.entreprise_id = ? AND t.date = ?
             ORDER BY t.depart_prevu, t.cree_le',
            [$this->entreprise(), $date]
        );
    }

    public function setChauffeur(string $id, string $chauffeurId): void
    {
        $this->run(
            'UPDATE tournees SET chauffeur_id = ? WHERE entreprise_id = ? AND id = ?',
            [$chauffeurId, $this->entreprise(), $id]
        );
    }

    /** Historique : le chauffeur voit les siennes, dispatcher/admin toutes. */
    public function parChauffeur(string $chauffeurId, ?string $depuis = null, ?string $jusquA = null, ?int $limite = null): array
    {
        $sqlCouleur = CouleursTournees::colonnePresente($this->pdo) ? self::SQL_COULEUR : 'NULL';
        $sql = 'SELECT t.*, ' . self::SQL_NOM . ' AS tournee_type_nom, ' . $sqlCouleur . ' AS tournee_type_couleur, u.nom AS chauffeur_nom
                FROM tournees t
                LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
                WHERE t.entreprise_id = ? AND t.chauffeur_id = ?';
        $params = [$this->entreprise(), $chauffeurId];
        if ($depuis !== null) {
            $sql .= ' AND t.date >= ?';
            $params[] = $depuis;
        }
        if ($jusquA !== null) {
            $sql .= ' AND t.date <= ?';
            $params[] = $jusquA;
        }
        $sql .= ' ORDER BY t.date DESC';
        if ($limite !== null) {
            $sql .= ' LIMIT ' . max(1, min(500, $limite));
        }

        return $this->fetchAll($sql, $params);
    }

    public function toutes(?string $depuis = null, ?string $jusquA = null, ?int $limite = null): array
    {
        $sqlCouleur = CouleursTournees::colonnePresente($this->pdo) ? self::SQL_COULEUR : 'NULL';
        $sql = 'SELECT t.*, ' . self::SQL_NOM . ' AS tournee_type_nom, ' . $sqlCouleur . ' AS tournee_type_couleur, u.nom AS chauffeur_nom
                FROM tournees t
                LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
                WHERE t.entreprise_id = ?';
        $params = [$this->entreprise()];
        if ($depuis !== null) {
            $sql .= ' AND t.date >= ?';
            $params[] = $depuis;
        }
        if ($jusquA !== null) {
            $sql .= ' AND t.date <= ?';
            $params[] = $jusquA;
        }
        $sql .= ' ORDER BY t.date DESC';
        if ($limite !== null) {
            $sql .= ' LIMIT ' . max(1, min(500, $limite));
        }

        return $this->fetchAll($sql, $params);
    }
}
