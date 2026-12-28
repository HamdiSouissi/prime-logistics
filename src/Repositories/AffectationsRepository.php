<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Support\CouleursTournees;

/**
 * Affectations du planning : date (DATE, un jour), tournée type, chauffeur, statut.
 * Un chauffeur peut avoir plusieurs affectations le même jour : l'interface
 * affiche seulement l'avertissement d'occupation, l'enregistrement reste possible.
 */
final class AffectationsRepository extends Repository
{
    private function colCouleur(): string
    {
        return CouleursTournees::colonnePresente($this->pdo) ? 'tt.couleur' : 'NULL';
    }

    public function find(string $id): ?array
    {
        $col = $this->colCouleur();
        return $this->fetchOne(
            "SELECT a.*, tt.nom AS tournee_type_nom, {$col} AS tournee_type_couleur, tt.ponctuelle AS tournee_type_ponctuelle, u.nom AS chauffeur_nom
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.id = ?",
            [$this->entreprise(), $id]
        );
    }

    /** Semaine du lundi au dimanche contenant la date donnée. */
    public function semaine(string $lundi): array
    {
        $col = $this->colCouleur();
        return $this->fetchAll(
            "SELECT a.*, tt.nom AS tournee_type_nom, {$col} AS tournee_type_couleur, tt.ponctuelle AS tournee_type_ponctuelle, u.nom AS chauffeur_nom
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.date >= ? AND a.date < DATE_ADD(?, INTERVAL 7 DAY)
             ORDER BY a.date, a.depart_prevu",
            [$this->entreprise(), $lundi, $lundi]
        );
    }

    /** Affectations d'un jour précis (V1.3 suivi en direct). */
    public function duJour(string $date): array
    {
        $col = $this->colCouleur();
        return $this->fetchAll(
            "SELECT a.*, tt.nom AS tournee_type_nom, {$col} AS tournee_type_couleur, u.nom AS chauffeur_nom, u.telephone AS chauffeur_telephone
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.date = ?
             ORDER BY a.depart_prevu, u.nom",
            [$this->entreprise(), $date]
        );
    }

    /**
     * Affectations d'un chauffeur pour une journée donnée — jour uniquement (M3 tours.today).
     * Le filtrage « aujourd'hui » se fait ici (SQL), pas côté client. Tri : tournée en cours
     * d'abord, puis celles à venir (heure de départ croissante), puis terminées / non faites.
     */
    public function duJourChauffeur(string $chauffeurId, string $date): array
    {
        $col = $this->colCouleur();
        return $this->fetchAll(
            "SELECT a.*, tt.nom AS tournee_type_nom, {$col} AS tournee_type_couleur
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.chauffeur_id = ? AND a.date = ?
             ORDER BY CASE a.statut WHEN 'en_cours' THEN 0 WHEN 'prevue' THEN 1 ELSE 2 END, a.depart_prevu",
            [$this->entreprise(), $chauffeurId, $date]
        );
    }

    public function findByJourChauffeur(string $date, string $chauffeurId): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM affectations WHERE entreprise_id = ? AND date = ? AND chauffeur_id = ?',
            [$this->entreprise(), $date, $chauffeurId]
        );
    }

    public function findByJourType(string $date, string $tourneeTypeId): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM affectations WHERE entreprise_id = ? AND date = ? AND tournee_type_id = ?',
            [$this->entreprise(), $date, $tourneeTypeId]
        );
    }

    /** Créer ou modifier une affectation ; statut conservé si la ligne existe. */
    public function upsert(string $date, string $tourneeTypeId, string $chauffeurId, ?string $departPrevu): string
    {
        $existing = $this->findByJourChauffeur($date, $chauffeurId);
        if ($existing !== null) {
            $memeType = (string) $existing['tournee_type_id'] === $tourneeTypeId;
            if ($memeType) {
                $this->run(
                    'UPDATE affectations SET depart_prevu = ? WHERE entreprise_id = ? AND id = ?',
                    [$departPrevu, $this->entreprise(), $existing['id']]
                );
            } else {
                $this->run(
                    'UPDATE affectations
                     SET tournee_type_id = ?, depart_prevu = ?,
                         ordre_chauffeur_json = NULL, ordre_modifie_par_chauffeur = 0, ordre_modifie_le = NULL
                     WHERE entreprise_id = ? AND id = ?',
                    [$tourneeTypeId, $departPrevu, $this->entreprise(), $existing['id']]
                );
            }

            return $existing['id'];
        }
        $id = self::uuid();
        $this->run(
            'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu)
             VALUES (?, ?, ?, ?, ?, ?)',
            [$id, $this->entreprise(), $date, $tourneeTypeId, $chauffeurId, $departPrevu]
        );

        return $id;
    }

    /** Crée toujours une nouvelle affectation (tournée libre ajoutée au planning du jour). */
    public function creerLibre(string $date, string $tourneeTypeId, string $chauffeurId, ?string $departPrevu): string
    {
        return $this->creer($date, $tourneeTypeId, $chauffeurId, $departPrevu);
    }

    /** Insère toujours une nouvelle affectation sans écraser les autres tournées du même jour. */
    public function creer(string $date, string $tourneeTypeId, string $chauffeurId, ?string $departPrevu): string
    {
        $id = self::uuid();
        $this->run(
            'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu)
             VALUES (?, ?, ?, ?, ?, ?)',
            [$id, $this->entreprise(), $date, $tourneeTypeId, $chauffeurId, $departPrevu]
        );

        return $id;
    }

    public function findByJourChauffeurEtType(string $date, string $chauffeurId, string $tourneeTypeId): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM affectations WHERE entreprise_id = ? AND date = ? AND chauffeur_id = ? AND tournee_type_id = ?',
            [$this->entreprise(), $date, $chauffeurId, $tourneeTypeId]
        );
    }

    /** Remet à 0 le marqueur `conflit_ignore` pour toutes les affectations de ce chauffeur ce jour-là. */
    public function reinitialiserConflitsIgnores(string $date, string $chauffeurId): void
    {
        $this->run(
            'UPDATE affectations SET conflit_ignore = 0 WHERE entreprise_id = ? AND date = ? AND chauffeur_id = ? AND conflit_ignore = 1',
            [$this->entreprise(), $date, $chauffeurId]
        );
    }

    /**
     * Marque les affectations comme ignorées (« Garder ainsi »).
     *
     * @param list<string> $affectationIds
     */
    public function ignorerConflits(array $affectationIds): int
    {
        $ids = array_values(array_unique(array_filter($affectationIds, static fn (string $v): bool => $v !== '')));
        if ($ids === []) {
            return 0;
        }
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->run(
            "UPDATE affectations SET conflit_ignore = 1 WHERE entreprise_id = ? AND id IN ($placeholders)",
            array_merge([$this->entreprise()], $ids)
        );
        return $stmt->rowCount();
    }

    public function unassign(string $id): void
    {
        $this->run('DELETE FROM affectations WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $id]);
    }

    /**
     * Met à jour une affectation prévue sur la même ligne (date, heure, chauffeur).
     * Réinitialise l'ordre personnalisé du chauffeur uniquement si le chauffeur ou le jour change.
     */
    public function modifier(
        string $id,
        string $date,
        string $departPrevu,
        string $chauffeurId,
        bool $reinitialiserOrdre
    ): void {
        if ($reinitialiserOrdre) {
            $this->run(
                "UPDATE affectations
                 SET date = ?, depart_prevu = ?, chauffeur_id = ?,
                     ordre_chauffeur_json = NULL, ordre_modifie_par_chauffeur = 0, ordre_modifie_le = NULL
                 WHERE entreprise_id = ? AND id = ? AND statut = 'prevue'",
                [$date, $departPrevu, $chauffeurId, $this->entreprise(), $id]
            );
            return;
        }
        $this->run(
            "UPDATE affectations
             SET date = ?, depart_prevu = ?, chauffeur_id = ?
             WHERE entreprise_id = ? AND id = ? AND statut = 'prevue'",
            [$date, $departPrevu, $chauffeurId, $this->entreprise(), $id]
        );
    }

    /** Cherche une autre affectation du même chauffeur le même jour (avertissement non bloquant). */
    public function autreDuJourChauffeur(string $date, string $chauffeurId, string $exclureId): ?array
    {
        return $this->fetchOne(
            'SELECT a.id, a.depart_prevu, tt.nom AS tournee_type_nom
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.date = ? AND a.chauffeur_id = ? AND a.id <> ?
             ORDER BY a.depart_prevu
             LIMIT 1',
            [$this->entreprise(), $date, $chauffeurId, $exclureId]
        );
    }

    /**
     * Copie de la semaine précédente : ajoute seulement les affectations
     * absentes (n'écrase jamais), ignore les journées passées.
     * @return array{0: int, 1: int} [copiées, déjà affectées]
     */
    public function copySemaine(string $lundiSource, string $lundiCible): array
    {
        // Audit ARC-01 : la copie de semaine est atomique.
        return self::enTransaction($this->pdo, fn (): array => $this->copySemaineInterne($lundiSource, $lundiCible));
    }

    /** @return array{0: int, 1: int} */
    private function copySemaineInterne(string $lundiSource, string $lundiCible): array
    {
        $rows = $this->fetchAll(
            'SELECT * FROM affectations
             WHERE entreprise_id = ? AND date >= ? AND date < DATE_ADD(?, INTERVAL 7 DAY)',
            [$this->entreprise(), $lundiSource, $lundiSource]
        );
        $existantes = $this->fetchAll(
            'SELECT date, chauffeur_id FROM affectations
             WHERE entreprise_id = ? AND date >= ? AND date < DATE_ADD(?, INTERVAL 7 DAY)',
            [$this->entreprise(), $lundiCible, $lundiCible]
        );
        $dejaSet = [];
        foreach ($existantes as $ex) {
            $dejaSet[(string) $ex['date'] . '|' . (string) $ex['chauffeur_id']] = true;
        }
        $statement = $this->pdo->prepare(
            'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu)
             VALUES (?, ?, DATE_ADD(?, INTERVAL ? DAY), ?, ?, ?)'
        );
        $copied = 0;
        $deja = 0;
        $aujourdhui = date('Y-m-d');
        foreach ($rows as $row) {
            // Audit QUA-02 : écart en jours calendaires (insensible au changement d'heure).
            $offset = (int) (new \DateTimeImmutable($lundiSource))->diff(new \DateTimeImmutable((string) $row['date']))->format('%r%a');
            $cible = (new \DateTimeImmutable($lundiCible))->modify(($offset >= 0 ? '+' : '') . $offset . ' days')->format('Y-m-d');
            if ($cible < $aujourdhui) {
                continue; // journées passées : jamais recopiées, ni comptées
            }
            $cle = $cible . '|' . (string) $row['chauffeur_id'];
            if (isset($dejaSet[$cle])) {
                $deja++;
                continue;
            }
            $dejaSet[$cle] = true;
            $statement->execute([
                self::uuid(),
                $this->entreprise(),
                $lundiCible,
                $offset,
                $row['tournee_type_id'],
                $row['chauffeur_id'],
                $row['depart_prevu'],
            ]);
            $copied++;
        }

        return [$copied, $deja];
    }

    /** Une affectation passée et jamais démarrée passe à « non_faite » (M3). */
    public function marquerNonFaites(string $limite): void
    {
        $this->run(
            "UPDATE affectations SET statut = 'non_faite'
             WHERE entreprise_id = ? AND statut = 'prevue' AND date < ?",
            [$this->entreprise(), $limite]
        );
    }

    public function setStatut(string $id, string $statut): void
    {
        $this->run(
            'UPDATE affectations SET statut = ? WHERE entreprise_id = ? AND id = ?',
            [$statut, $this->entreprise(), $id]
        );
    }

    /**
     * Enregistre l'ordre choisi par le chauffeur sur son affectation future (non démarrée).
     *
     * @param list<string> $placeIds
     */
    public function sauvegarderOrdreChauffeur(string $id, string $chauffeurId, array $placeIds): bool
    {
        $json = json_encode(array_values($placeIds), JSON_THROW_ON_ERROR);
        $statement = $this->run(
            "UPDATE affectations
             SET ordre_chauffeur_json = ?, ordre_modifie_par_chauffeur = 1, ordre_modifie_le = NOW()
             WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ? AND statut = 'prevue'",
            [$json, $this->entreprise(), $id, $chauffeurId]
        );

        return $statement->rowCount() > 0;
    }

    /** Réinitialise l'ordre personnalisé du chauffeur sur une affectation future (retour à l'ordre optimisé). */
    public function reinitialiserOrdreChauffeur(string $id, string $chauffeurId): bool
    {
        $statement = $this->run(
            "UPDATE affectations
             SET ordre_chauffeur_json = NULL, ordre_modifie_par_chauffeur = 0, ordre_modifie_le = NULL
             WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ? AND statut = 'prevue'",
            [$this->entreprise(), $id, $chauffeurId]
        );

        return $statement->rowCount() > 0;
    }

    /**
     * Applique l'ordre personnalisé du chauffeur sur une liste de lieux de tournée type.
     *
     * @param list<array<string, mixed>> $lieux
     * @return list<array<string, mixed>>
     */
    public static function appliquerOrdreChauffeur(array $lieux, ?string $ordreJson): array
    {
        if ($ordreJson === null || $ordreJson === '' || $lieux === []) {
            return $lieux;
        }
        $ordre = json_decode($ordreJson, true);
        if (!is_array($ordre) || $ordre === []) {
            return $lieux;
        }
        $parId = [];
        foreach ($lieux as $lieu) {
            $parId[(string) ($lieu['id'] ?? '')] = $lieu;
        }
        $resultat = [];
        $vus = [];
        foreach ($ordre as $placeId) {
            if (!is_string($placeId) || !isset($parId[$placeId]) || isset($vus[$placeId])) {
                continue;
            }
            $resultat[] = $parId[$placeId];
            $vus[$placeId] = true;
        }
        foreach ($lieux as $lieu) {
            $id = (string) ($lieu['id'] ?? '');
            if (!isset($vus[$id])) {
                $resultat[] = $lieu;
            }
        }

        return $resultat;
    }
}
