<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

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
        $this->run(
            'INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, date)
             VALUES (?, ?, ?, ?, ?)',
            [$id, $this->entreprise(), $chauffeurId, $affectationId, $date]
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
        $this->run(
            'INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date,
                                   depart_reel, fin_reelle, conduite_s, sur_place_s, pauses_s)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $id, $this->entreprise(), $chauffeurId, $tourneeTypeId, $tourneeTypeNom, $date,
                $temps['depart_reel'], $temps['fin_reelle'], $temps['conduite_s'], $temps['sur_place_s'], $temps['pauses_s'],
            ]
        );

        return true;
    }

    public function setStatut(string $id, array $fields): void
    {
        $allowed = ['depart_reel', 'fin_reelle', 'distance_m', 'conduite_s', 'sur_place_s', 'pauses_s', 'retour_depot'];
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

    public function setChauffeur(string $id, string $chauffeurId): void
    {
        $this->run(
            'UPDATE tournees SET chauffeur_id = ? WHERE entreprise_id = ? AND id = ?',
            [$chauffeurId, $this->entreprise(), $id]
        );
    }

    /** Historique : le chauffeur voit les siennes, dispatcher/admin toutes. */
    public function parChauffeur(string $chauffeurId, ?string $depuis = null, ?string $jusquA = null): array
    {
        $sql = 'SELECT t.*, u.nom AS chauffeur_nom
                FROM tournees t
                LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id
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

        return $this->fetchAll($sql . ' ORDER BY t.date DESC', $params);
    }

    public function toutes(?string $depuis = null, ?string $jusquA = null): array
    {
        $sql = 'SELECT t.*, u.nom AS chauffeur_nom
                FROM tournees t
                LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id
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

        return $this->fetchAll($sql . ' ORDER BY t.date DESC', $params);
    }
}
