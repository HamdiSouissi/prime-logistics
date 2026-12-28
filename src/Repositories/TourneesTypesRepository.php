<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Support\CouleursTournees;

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
                    l.archive, l.enseigne, l.creneau_debut, l.creneau_fin, l.duree_apprise_min
             FROM tournees_types_lieux ttl
             JOIN lieux l ON l.id = ttl.lieu_id AND l.entreprise_id = ?
             WHERE ttl.tournee_type_id = ? AND ttl.archive = 0 AND l.archive = 0
             ORDER BY ttl.position',
            [$this->entreprise(), $id]
        );

        return $tournee;
    }

    /**
     * Audit PERF-03 : lieux (non archivés, dans l'ordre) de plusieurs tournées
     * types en UNE requête, au lieu d'un findAvecLieux() par tournée.
     *
     * @param list<string> $ids
     * @return array<string, list<array<string, mixed>>> lieux par identifiant de tournée type
     */
    public function lieuxParTournees(array $ids): array
    {
        $ids = array_values(array_unique(array_filter($ids, static fn ($id): bool => is_string($id) && $id !== '')));
        if ($ids === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($ids), '?'));
        $lignes = $this->fetchAll(
            "SELECT ttl.tournee_type_id, ttl.position, ttl.lieu_id, l.id, l.nom, l.numero, l.telephone, l.email, l.informations, l.adresse,
                    l.lat, l.lng, l.type, l.favori, l.archive, l.enseigne, l.creneau_debut, l.creneau_fin, l.duree_apprise_min
             FROM tournees_types_lieux ttl
             JOIN tournees_types tt ON tt.id = ttl.tournee_type_id AND tt.entreprise_id = ?
             JOIN lieux l ON l.id = ttl.lieu_id AND l.entreprise_id = tt.entreprise_id
             WHERE ttl.tournee_type_id IN ($marques) AND ttl.archive = 0 AND l.archive = 0
             ORDER BY ttl.tournee_type_id, ttl.position",
            [$this->entreprise(), ...$ids]
        );
        $parTournee = array_fill_keys($ids, []);
        foreach ($lignes as $ligne) {
            $tourneeTypeId = (string) $ligne['tournee_type_id'];
            unset($ligne['tournee_type_id']);
            $parTournee[$tourneeTypeId][] = $ligne;
        }

        return $parTournee;
    }

    /** Renvoie toutes les couleurs déjà attribuées aux tournées types de l'entreprise. */
    public function couleursUtilisees(): array
    {
        if (!CouleursTournees::colonnePresente($this->pdo)) {
            return [];
        }
        $rows = $this->fetchAll(
            'SELECT couleur FROM tournees_types WHERE entreprise_id = ? AND couleur IS NOT NULL',
            [$this->entreprise()]
        );

        return array_values(array_filter(array_map(
            static fn (array $r): ?string => CouleursTournees::normaliser(is_string($r['couleur'] ?? null) ? $r['couleur'] : null),
            $rows
        )));
    }

    public function create(string $id, string $nom, bool $ponctuelle = false, ?string $couleur = null): void
    {
        if (!CouleursTournees::colonnePresente($this->pdo)) {
            $this->run(
                'INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, ?)',
                [$id, $this->entreprise(), $nom, $ponctuelle ? 1 : 0]
            );

            return;
        }
        $utilisees = $this->couleursUtilisees();
        $choisie = CouleursTournees::normaliser($couleur);
        if ($choisie === null || in_array($choisie, $utilisees, true)) {
            $choisie = CouleursTournees::prochaineCouleur($utilisees);
        }
        $this->run(
            'INSERT INTO tournees_types (id, entreprise_id, nom, couleur, ponctuelle) VALUES (?, ?, ?, ?, ?)',
            [$id, $this->entreprise(), $nom, $choisie, $ponctuelle ? 1 : 0]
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
        // Audit ARC-01 : remplacement atomique (jamais de tournée type vidée à mi-chemin).
        // Audit SEC-13 : la tournée type ET chaque lieu doivent appartenir à l'entreprise.
        self::enTransaction($this->pdo, function () use ($tourneeTypeId, $lieux): void {
            $proprietaire = $this->fetchOne(
                'SELECT id FROM tournees_types WHERE entreprise_id = ? AND id = ? FOR UPDATE',
                [$this->entreprise(), $tourneeTypeId]
            );
            if ($proprietaire === null) {
                throw new \DomainException('Tournée type introuvable.');
            }
            $archivesConserves = $this->fetchAll(
                'SELECT ttl.lieu_id, ttl.position
                 FROM tournees_types_lieux ttl
                 JOIN lieux l ON l.id = ttl.lieu_id AND l.entreprise_id = ?
                 WHERE ttl.tournee_type_id = ? AND ttl.archive = 1 AND l.archive = 1
                 ORDER BY ttl.position ASC',
                [$this->entreprise(), $tourneeTypeId]
            );
            $this->run('DELETE FROM tournees_types_lieux WHERE tournee_type_id = ?', [$tourneeTypeId]);
            $statement = $this->pdo->prepare(
                'INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive)
                 SELECT ?, l.id, ?, ? FROM lieux l WHERE l.entreprise_id = ? AND l.id = ?'
            );
            $position = 0;
            $positionsOccupees = [];
            $lieuxInseres = [];
            foreach (array_values($lieux) as $lieu) {
                $lieuId = (string) $lieu['id'];
                $statement->execute([
                    $tourneeTypeId,
                    $position,
                    !empty($lieu['archive']) ? 1 : 0,
                    $this->entreprise(),
                    $lieuId,
                ]);
                if ($statement->rowCount() > 0) {
                    $positionsOccupees[$position] = true;
                    $lieuxInseres[$lieuId] = true;
                    $position++;
                }
            }
            $maxPos = $position - 1;
            foreach ($archivesConserves as $arch) {
                $archId = (string) $arch['lieu_id'];
                if (isset($lieuxInseres[$archId])) {
                    continue;
                }
                $posCible = (int) $arch['position'];
                if (isset($positionsOccupees[$posCible])) {
                    $maxPos++;
                    $posCible = $maxPos;
                } else {
                    $maxPos = max($maxPos, $posCible);
                }
                $statement->execute([
                    $tourneeTypeId,
                    $posCible,
                    1,
                    $this->entreprise(),
                    $archId,
                ]);
                if ($statement->rowCount() > 0) {
                    $positionsOccupees[$posCible] = true;
                    $lieuxInseres[$archId] = true;
                }
            }
        });
    }

    /** Dates d'affectations à venir (aujourd'hui inclus) pour une tournée type. */
    public function affectationsFuturesDates(string $tourneeTypeId): array
    {
        $rows = $this->fetchAll(
            'SELECT DISTINCT date FROM affectations
             WHERE entreprise_id = ? AND tournee_type_id = ? AND date >= CURDATE()
             ORDER BY date ASC',
            [$this->entreprise(), $tourneeTypeId]
        );

        return array_map(static fn (array $r): string => (string) $r['date'], $rows);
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

    /**
     * Ajoute/déplace des lieux vers `$toId` dans une seule transaction :
     * retire chaque lieu de son éventuelle autre tournée type (non ponctuelle),
     * recompacte les positions des tournées sources, puis ajoute à la cible.
     *
     * @param list<string> $placeIds
     * @return array{added_count:int, removed_from:list<array{id:string, nom:string, count:int, future_dates:list<string>}>, tourtype:array}
     */
    public function movePlaces(string $toId, array $placeIds): array
    {
        $cible = $this->find($toId);
        if ($cible === null) {
            throw new \RuntimeException('TOURTYPE_NOT_FOUND');
        }

        $uniques = [];
        foreach ($placeIds as $pid) {
            $id = trim((string) $pid);
            if ($id !== '' && !in_array($id, $uniques, true)) {
                $uniques[] = $id;
            }
        }
        if ($uniques === []) {
            return [
                'added_count' => 0,
                'removed_from' => [],
                'tourtype' => $this->findAvecLieux($toId) ?? $cible,
            ];
        }

        $placeholders = implode(',', array_fill(0, count($uniques), '?'));
        $lieuxValidesRows = $this->fetchAll(
            "SELECT id FROM lieux WHERE entreprise_id = ? AND id IN ($placeholders)",
            [$this->entreprise(), ...$uniques]
        );
        $validesSet = array_flip(array_map(static fn (array $r): string => (string) $r['id'], $lieuxValidesRows));
        $valides = array_values(array_filter($uniques, static fn (string $id): bool => isset($validesSet[$id])));
        if ($valides === []) {
            return [
                'added_count' => 0,
                'removed_from' => [],
                'tourtype' => $this->findAvecLieux($toId) ?? $cible,
            ];
        }

        $inValides = implode(',', array_fill(0, count($valides), '?'));
        $impactes = [];

        $this->pdo->beginTransaction();
        try {
            // 1. Repérer les appartenances actives dans les autres tournées types non ponctuelles.
            $autresRows = $this->fetchAll(
                "SELECT ttl.tournee_type_id, tt.nom, ttl.lieu_id
                 FROM tournees_types_lieux ttl
                 JOIN tournees_types tt ON tt.id = ttl.tournee_type_id
                 WHERE tt.entreprise_id = ? AND tt.ponctuelle = 0 AND ttl.archive = 0
                   AND ttl.tournee_type_id <> ? AND ttl.lieu_id IN ($inValides)",
                [$this->entreprise(), $toId, ...$valides]
            );
            foreach ($autresRows as $row) {
                $fromId = (string) $row['tournee_type_id'];
                if (!isset($impactes[$fromId])) {
                    $impactes[$fromId] = ['id' => $fromId, 'nom' => (string) $row['nom'], 'count' => 0];
                }
                $impactes[$fromId]['count']++;
            }

            // 2. Retirer des autres tournées sources et recompacter leurs positions.
            foreach (array_keys($impactes) as $fromId) {
                $this->run(
                    "DELETE FROM tournees_types_lieux WHERE tournee_type_id = ? AND lieu_id IN ($inValides)",
                    [$fromId, ...$valides]
                );
                $restants = $this->fetchAll(
                    'SELECT lieu_id AS id, archive FROM tournees_types_lieux WHERE tournee_type_id = ? ORDER BY position ASC',
                    [$fromId]
                );
                $this->replaceLieux($fromId, $restants);
            }

            // 3. Ajouter les lieux non encore actifs à la tournée cible.
            $actifsRows = $this->fetchAll(
                'SELECT lieu_id FROM tournees_types_lieux WHERE tournee_type_id = ? AND archive = 0',
                [$toId]
            );
            $dejaActifs = array_flip(array_map(static fn (array $r): string => (string) $r['lieu_id'], $actifsRows));

            $aAjouter = array_values(array_filter($valides, static fn (string $id): bool => !isset($dejaActifs[$id])));
            \PrimeLogistics\Services\Forfaits\Limites::verifierAjoutArrets(
                \PrimeLogistics\Services\Forfaits\Limites::verrou($this->pdo, $this->entreprise()),
                count($dejaActifs),
                count($dejaActifs) + count($aAjouter)
            );
            $addedCount = 0;
            if ($aAjouter !== []) {
                // Nettoyer d'éventuelles lignes archivées sur la cible pour éviter uq_type_lieu.
                $inAjout = implode(',', array_fill(0, count($aAjouter), '?'));
                $this->run(
                    "DELETE FROM tournees_types_lieux WHERE tournee_type_id = ? AND archive = 1 AND lieu_id IN ($inAjout)",
                    [$toId, ...$aAjouter]
                );
                $maxPosRow = $this->fetchOne(
                    'SELECT COALESCE(MAX(position), -1) AS max_pos FROM tournees_types_lieux WHERE tournee_type_id = ?',
                    [$toId]
                );
                $pos = (int) ($maxPosRow['max_pos'] ?? -1) + 1;
                $insert = $this->pdo->prepare(
                    'INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)'
                );
                foreach ($aAjouter as $lieuId) {
                    $insert->execute([$toId, $lieuId, $pos]);
                    $pos++;
                    $addedCount++;
                }
            }

            $this->pdo->commit();
        } catch (\Throwable $error) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $error;
        }

        $removedFrom = [];
        foreach ($impactes as $item) {
            $removedFrom[] = [
                'id' => $item['id'],
                'nom' => $item['nom'],
                'count' => $item['count'],
                'future_dates' => $this->affectationsFuturesDates($item['id']),
            ];
        }

        return [
            'added_count' => $addedCount,
            'removed_from' => $removedFrom,
            'tourtype' => $this->findAvecLieux($toId) ?? $cible,
        ];
    }

    public function delete(string $id): void
    {
        $this->run('DELETE FROM tournees_types WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $id]);
    }
}
