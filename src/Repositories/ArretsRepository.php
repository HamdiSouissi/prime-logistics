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

    public function upsert(string $tourneeId, string $arretId, string $lieuId, int $position): void
    {
        if ($this->find($tourneeId, $arretId) !== null) {
            return;
        }
        $this->run(
            'INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position)
             VALUES (?, ?, ?, ?, ?)',
            [$arretId, $this->entreprise(), $tourneeId, $lieuId, $position]
        );
    }

    /**
     * Mise à jour d'un arrêt depuis les événements terrain : seul le terrain
     * l'emporte, chaque champ est conservé s'il est déjà renseigné (COALESCE).
     * @param array<string, mixed> $fields
     */
    public function maj(string $tourneeId, string $arretId, array $fields): void
    {
        $colonnes = ['statut', 'arrivee_reelle', 'arrivee_lat', 'arrivee_lng',
            'fin_sur_place', 'fin_lat', 'fin_lng', 'duree_s', 'motif_echec'];
        $sets = [];
        $params = [];
        foreach ($colonnes as $colonne) {
            if (array_key_exists($colonne, $fields) && $fields[$colonne] !== null) {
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
}
