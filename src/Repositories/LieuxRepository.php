<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class LieuxRepository extends Repository
{
    public function list(): array
    {
        return $this->fetchAll('SELECT * FROM lieux WHERE entreprise_id = ? ORDER BY nom', [$this->entreprise()]);
    }

    public function find(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM lieux WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    public function save(array $lieu): string
    {
        $id = $lieu['id'] ?? self::uuid();
        $existing = $this->find($id);
        if ($existing === null && self::uuidPris($this->pdo, 'lieux', (string) $id)) {
            // Audit SEC-13 : identifiant pris par une autre entreprise → nouvel UUID, sans erreur révélatrice.
            $id = self::uuid();
        }
        if ($existing === null) {
            $this->run(
                'INSERT INTO lieux (id, entreprise_id, nom, telephone, email, informations, adresse, lat, lng, type, enseigne, creneau_debut, creneau_fin, favori)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $id,
                    $this->entreprise(),
                    $lieu['nom'],
                    $lieu['telephone'] ?? null,
                    $lieu['email'] ?? null,
                    $lieu['informations'] ?? null,
                    $lieu['adresse'] ?? null,
                    $lieu['lat'],
                    $lieu['lng'],
                    $lieu['type'] ?? 'magasin',
                    $lieu['enseigne'] ?? null,
                    $lieu['creneau_debut'] ?? null,
                    $lieu['creneau_fin'] ?? null,
                    !empty($lieu['favori']) ? 1 : 0,
                ]
            );

            return $id;
        }
        $this->run(
            'UPDATE lieux SET nom = ?, telephone = ?, email = ?, informations = ?, adresse = ?, lat = ?, lng = ?, type = ?, enseigne = ?,
                creneau_debut = ?, creneau_fin = ?, favori = ?
             WHERE entreprise_id = ? AND id = ?',
            [
                $lieu['nom'],
                $lieu['telephone'] ?? null,
                $lieu['email'] ?? null,
                $lieu['informations'] ?? null,
                $lieu['adresse'] ?? null,
                $lieu['lat'],
                $lieu['lng'],
                $lieu['type'] ?? 'magasin',
                $lieu['enseigne'] ?? null,
                $lieu['creneau_debut'] ?? null,
                $lieu['creneau_fin'] ?? null,
                !empty($lieu['favori']) ? 1 : 0,
                $this->entreprise(),
                $id,
            ]
        );

        return $id;
    }

    /**
     * « Archiver » un lieu = le retirer des favoris (favori = 0). Le lieu reste dans
     * le carnet et dans les tournées types qui l'utilisent : un retrait d'une tournée
     * type passe par tournees_types_lieux.archive (audit QUA-05 : statut clarifié).
     */
    public function archive(string $id): void
    {
        $this->run('UPDATE lieux SET favori = 0 WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $id]);
    }

    /**
     * Rapprochement à moins de 50 m (même nom ou même adresse) : sert à
     * l'import du téléphone (M6) pour ne pas dupliquer un lieu existant.
     */
    public function findProche(float $lat, float $lng, ?string $nom = null, ?string $adresse = null): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM lieux
             WHERE entreprise_id = ?
               AND lat BETWEEN ? AND ?
               AND lng BETWEEN ? AND ?
               AND ((? IS NOT NULL AND nom = ?) OR (? IS NOT NULL AND adresse = ?))
             LIMIT 1',
            [
                $this->entreprise(),
                $lat - 0.0005, $lat + 0.0005,
                $lng - 0.0005, $lng + 0.0005,
                $nom, $nom,
                $adresse, $adresse,
            ]
        );
    }

    /** Mise à jour de la durée apprise (médiane calculée côté serveur, M3). */
    public function setDureeApprise(string $id, ?int $dureeMin, int $nbPassages): void
    {
        $this->run(
            'UPDATE lieux SET duree_apprise_min = ?, nb_passages = ? WHERE entreprise_id = ? AND id = ?',
            [$dureeMin, $nbPassages, $this->entreprise(), $id]
        );
    }
}
