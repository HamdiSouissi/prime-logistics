<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class TourneesTypesRepository extends Repository
{
    public function list(): array
    {
        return $this->fetchAll(
            'SELECT * FROM tournees_types WHERE entreprise_id = ? AND ponctuelle = 0 ORDER BY nom',
            [$this->entreprise()]
        );
    }

    public function find(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM tournees_types WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    /** Tournée type avec ses lieux et leur ordre (les points archivés sortent). */
    public function findAvecLieux(string $id): ?array
    {
        $tournee = $this->find($id);
        if ($tournee === null) {
            return null;
        }
        $tournee['lieux'] = $this->fetchAll(
            'SELECT ttl.position, ttl.lieu_id, l.id, l.nom, l.telephone, l.email, l.informations, l.adresse, l.lat, l.lng, l.type, l.favori,
                    l.enseigne, l.creneau_debut, l.creneau_fin, l.duree_apprise_min
             FROM tournees_types_lieux ttl
             JOIN lieux l ON l.id = ttl.lieu_id
             WHERE ttl.tournee_type_id = ? AND ttl.archive = 0
             ORDER BY ttl.position',
            [$id]
        );

        return $tournee;
    }

    public function create(string $id, string $nom, bool $ponctuelle = false): void
    {
        $this->run(
            'INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, ?)',
            [$id, $this->entreprise(), $nom, $ponctuelle ? 1 : 0]
        );
    }

    public function rename(string $id, string $nom): void
    {
        $this->run(
            'UPDATE tournees_types SET nom = ? WHERE entreprise_id = ? AND id = ?',
            [$nom, $this->entreprise(), $id]
        );
    }

    public function replaceLieux(string $tourneeTypeId, array $lieux): void
    {
        // lieux : liste ordonnée [{id, archive?}]
        $this->run('DELETE FROM tournees_types_lieux WHERE tournee_type_id = ?', [$tourneeTypeId]);
        $statement = $this->pdo->prepare(
            'INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive)
             VALUES (?, ?, ?, ?)'
        );
        foreach (array_values($lieux) as $position => $lieu) {
            $statement->execute([
                $tourneeTypeId,
                (string) $lieu['id'],
                $position,
                !empty($lieu['archive']) ? 1 : 0,
            ]);
        }
    }

    /** Une tournée type affectée dans le futur ne peut pas être supprimée (M3). */
    public function affectationsFutures(string $tourneeTypeId): int
    {
        return (int) $this->fetchOne(
            'SELECT COUNT(*) AS total FROM affectations
             WHERE entreprise_id = ? AND tournee_type_id = ? AND date >= CURDATE()',
            [$this->entreprise(), $tourneeTypeId]
        )['total'];
    }

    public function delete(string $id): void
    {
        $this->run('DELETE FROM tournees_types WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $id]);
    }
}
