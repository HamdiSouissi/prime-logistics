<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class ArretsRepository extends Repository
{
    public function find(string $tourneeId, string $arretId): ?array
    {
        return $this->fetchOne(
            'SELECT a.* FROM arrets a
             WHERE a.entreprise_id = ? AND a.tournee_id = ? AND a.id = ?',
            [$this->entreprise(), $tourneeId, $arretId]
        );
    }

    public function pourTournee(string $tourneeId): array
    {
        return $this->fetchAll(
            'SELECT a.* FROM arrets a
             WHERE a.entreprise_id = ? AND a.tournee_id = ?
             ORDER BY a.position',
            [$this->entreprise(), $tourneeId]
        );
    }

    /** Arrêts de plusieurs tournées pour l'export : lieux joints, ordre par tournée. */
    public function pourExport(array $tourneeIds): array
    {
        if ($tourneeIds === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($tourneeIds), '?'));

        $rows = $this->fetchAll(
            "SELECT a.id AS arret_id, a.tournee_id, t.date AS tournee_date, a.position, a.statut, a.arrivee_prevue,
                    a.arrivee_reelle, a.fin_sur_place, a.motif_echec, a.note,
                    a.lieu_id AS lieu_id,
                    COALESCE(l.nom, a.lieu_nom, 'Point supprimé') AS nom,
                    l.numero AS numero,
                    COALESCE(l.adresse, a.lieu_adresse) AS adresse,
                    COALESCE(l.type, 'magasin') AS type,
                    l.enseigne, l.lat, l.lng,
                    l.creneau_debut, l.creneau_fin, l.telephone, l.email, l.informations
             FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
             LEFT JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.tournee_id IN ($marques)
             ORDER BY a.tournee_id, a.position",
            [$this->entreprise(), ...$tourneeIds]
        );
        if ($rows === [] || !DemandesRepository::tablePresente($this->pdo)) {
            return $rows;
        }
        $parDate = [];
        foreach ($rows as $idx => $r) {
            $d = (string) ($r['tournee_date'] ?? '');
            if ($d !== '' && !empty($r['lieu_id'])) {
                $parDate[$d][] = $idx;
            }
        }
        foreach ($parDate as $d => $indices) {
            $subset = array_map(static fn (int $i): array => $rows[$i], $indices);
            $maj = DemandesRepository::appliquerCreneauxEffectifs($this->pdo, $this->entreprise(), $d, $subset, 'lieu_id');
            foreach ($indices as $k => $idx) {
                $rows[$idx] = $maj[$k];
            }
        }

        return $rows;
    }

    /** Arrêt encore ouvert (prevu, sans fin sur place) d'un lieu dans la tournée, le plus proche du début. */
    public function ouvertDuLieu(string $tourneeId, string $lieuId): ?string
    {
        $ligne = $this->fetchOne(
            'SELECT id FROM arrets
             WHERE entreprise_id = ? AND tournee_id = ? AND lieu_id = ? AND statut = \'prevu\' AND fin_sur_place IS NULL
             ORDER BY position, id LIMIT 1',
            [$this->entreprise(), $tourneeId, $lieuId]
        );

        return $ligne !== null ? (string) $ligne['id'] : null;
    }

    /** V1.6 — Signale au téléphone que les points de la tournée ont changé (sans la migration 023 : sans effet). */
    public function incrementerRevision(string $tourneeId): void
    {
        try {
            $this->run('UPDATE tournees SET points_revision = points_revision + 1 WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $tourneeId]);
        } catch (\PDOException) {
            // colonne absente : migration 023 pas encore passée
        }
    }

    public function upsert(string $tourneeId, string $arretId, string $lieuId, int $position): void
    {
        if ($this->find($tourneeId, $arretId) !== null) {
            return;
        }
        if (self::uuidPris($this->pdo, 'arrets', $arretId)) {
            throw new IdentifiantPrisException('Identifiant d’arrêt indisponible.');
        }
        $lieu = $this->fetchOne(
            'SELECT nom, adresse FROM lieux WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $lieuId]
        );
        $this->run(
            'INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, lieu_nom, lieu_adresse, position)
             VALUES (?, ?, ?, ?, ?, ?, ?)',
            [
                $arretId,
                $this->entreprise(),
                $tourneeId,
                $lieuId,
                $lieu['nom'] ?? null,
                $lieu['adresse'] ?? null,
                $position,
            ]
        );
    }

    /**
     * Mise à jour d'un arrêt depuis les événements terrain : seul le terrain
     * l'emporte, chaque champ est conservé s'il est déjà renseigné (COALESCE).
     * @param array<string, mixed> $fields
     */
    public function maj(string $tourneeId, string $arretId, array $fields, bool $autoriserNull = false): void
    {
        $colonnes = ['statut', 'arrivee_prevue', 'arrivee_reelle', 'arrivee_lat', 'arrivee_lng',
            'fin_sur_place', 'fin_lat', 'fin_lng', 'duree_s', 'motif_echec'];
        $sets = [];
        $params = [];
        foreach ($colonnes as $colonne) {
            if (array_key_exists($colonne, $fields) && ($autoriserNull || $fields[$colonne] !== null)) {
                $sets[] = $colonne . ' = ?';
                $params[] = $fields[$colonne];
            }
        }
        if ($sets === []) {
            return;
        }
        $this->run(
            'UPDATE arrets SET ' . implode(', ', $sets)
            . ' WHERE entreprise_id = ? AND tournee_id = ? AND id = ?',
            [...$params, $this->entreprise(), $tourneeId, $arretId]
        );
    }

    /** Réorganiser : nouvelle position d'un arrêt. */
    public function setPosition(string $tourneeId, string $arretId, int $position): void
    {
        $this->run(
            'UPDATE arrets SET position = ? WHERE entreprise_id = ? AND tournee_id = ? AND id = ?',
            [$position, $this->entreprise(), $tourneeId, $arretId]
        );
    }

    /**
     * Compteurs du suivi en direct (V1.3) : nombre d'arrêts par statut, par tournée.
     * Lignes [tournee_id, statut, total].
     */
    public function compteursParTournee(array $tourneeIds): array
    {
        if ($tourneeIds === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($tourneeIds), '?'));

        return $this->fetchAll(
            "SELECT tournee_id, statut, COUNT(*) AS total FROM arrets
             WHERE entreprise_id = ? AND tournee_id IN ($marques)
             GROUP BY tournee_id, statut",
            [$this->entreprise(), ...$tourneeIds]
        );
    }
}
