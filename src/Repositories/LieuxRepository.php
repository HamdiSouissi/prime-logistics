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
     * Archive ou réactive un lieu de l'entreprise.
     * L'archivage (archive = 1) retire aussi le point des favoris et des tournées types
     * actives de l'entreprise. La réactivation (archive = 0) le rend de nouveau
     * utilisable sans le réinjecter automatiquement dans ses anciennes tournées.
     */
    public function archive(string $id, bool $archive = true): void
    {
        if (!$archive) {
            $this->run(
                'UPDATE lieux SET archive = 0 WHERE entreprise_id = ? AND id = ?',
                [$this->entreprise(), $id]
            );

            return;
        }

        self::enTransaction($this->pdo, function () use ($id): void {
            $this->run(
                'UPDATE lieux SET archive = 1, favori = 0 WHERE entreprise_id = ? AND id = ?',
                [$this->entreprise(), $id]
            );
            $this->run(
                'DELETE ttl FROM tournees_types_lieux ttl
                 JOIN tournees_types tt ON tt.id = ttl.tournee_type_id
                 WHERE tt.entreprise_id = ? AND ttl.lieu_id = ?',
                [$this->entreprise(), $id]
            );
        });
    }

    /**
     * Retourne les identifiants de lieux archivés appartenant à l'entreprise parmi `$ids`.
     *
     * @param list<string> $ids
     * @return list<string>
     */
    public function findArchivesParmi(array $ids): array
    {
        $uniques = array_values(array_unique(array_filter(
            $ids,
            static fn ($id): bool => is_string($id) && trim($id) !== ''
        )));
        if ($uniques === []) {
            return [];
        }
        $placeholders = implode(', ', array_fill(0, count($uniques), '?'));
        $rows = $this->fetchAll(
            "SELECT id FROM lieux WHERE entreprise_id = ? AND archive = 1 AND id IN ($placeholders)",
            [$this->entreprise(), ...$uniques]
        );

        return array_map(static fn (array $row): string => (string) $row['id'], $rows);
    }

    /**
     * Suppression définitive d'un point (préalablement archivé) dans une transaction :
     * - fige nom et adresse dans arrets et passe lieu_id à NULL (historique lisible) ;
     * - supprime ses liens dans tournees_types_lieux ;
     * - nettoie les affectations futures (ordre_chauffeur_json + tournées ponctuelles vides) ;
     * - supprime la ligne dans lieux.
     */
    public function deleteDefinitif(string $id): void
    {
        self::enTransaction($this->pdo, function () use ($id): void {
            $entrepriseId = $this->entreprise();

            // 1. Conserver l'instantané nom/adresse sur les arrêts passés puis détacher la FK.
            $this->run(
                'UPDATE arrets a
                 JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
                 SET a.lieu_nom = COALESCE(a.lieu_nom, l.nom),
                     a.lieu_adresse = COALESCE(a.lieu_adresse, l.adresse),
                     a.lieu_id = NULL
                 WHERE a.entreprise_id = ? AND a.lieu_id = ?',
                [$entrepriseId, $id]
            );

            // 2. Retirer le lieu des tournées types de l'entreprise.
            $this->run(
                'DELETE ttl FROM tournees_types_lieux ttl
                 JOIN tournees_types tt ON tt.id = ttl.tournee_type_id
                 WHERE tt.entreprise_id = ? AND ttl.lieu_id = ?',
                [$entrepriseId, $id]
            );

            // 3. Nettoyer l'ordre personnalisé et les affectations futures de tournées ponctuelles désormais vides.
            $affectationsFutures = $this->fetchAll(
                "SELECT a.id, a.tournee_type_id, a.ordre_chauffeur_json, tt.ponctuelle
                 FROM affectations a
                 JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
                 WHERE a.entreprise_id = ? AND a.statut = 'prevue' AND a.date >= CURDATE()",
                [$entrepriseId]
            );
            foreach ($affectationsFutures as $aff) {
                if (!empty($aff['ordre_chauffeur_json'])) {
                    $ordre = json_decode((string) $aff['ordre_chauffeur_json'], true);
                    if (is_array($ordre) && in_array($id, $ordre, true)) {
                        $filtre = array_values(array_filter(
                            $ordre,
                            static fn ($item): bool => (string) $item !== $id
                        ));
                        $this->run(
                            'UPDATE affectations SET ordre_chauffeur_json = ? WHERE entreprise_id = ? AND id = ?',
                            [$filtre === [] ? null : json_encode($filtre, JSON_UNESCAPED_UNICODE), $entrepriseId, (string) $aff['id']]
                        );
                    }
                }
                if (!empty($aff['ponctuelle'])) {
                    $restants = $this->fetchOne(
                        'SELECT COUNT(*) AS total FROM tournees_types_lieux WHERE tournee_type_id = ?',
                        [(string) $aff['tournee_type_id']]
                    );
                    if ((int) ($restants['total'] ?? 0) === 0) {
                        $this->run(
                            'DELETE FROM affectations WHERE entreprise_id = ? AND id = ?',
                            [$entrepriseId, (string) $aff['id']]
                        );
                        $this->run(
                            'DELETE FROM tournees_types WHERE entreprise_id = ? AND id = ? AND ponctuelle = 1',
                            [$entrepriseId, (string) $aff['tournee_type_id']]
                        );
                    }
                }
            }

            // 4. Supprimer le lieu lui-même.
            $this->run(
                'DELETE FROM lieux WHERE entreprise_id = ? AND id = ?',
                [$entrepriseId, $id]
            );
        });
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
