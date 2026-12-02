<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class ArretsRepository extends Repository
{
    public function find(string $tourneeId, string $arretId): ?array
    {
        return $this->fetchOne(
            'SELECT a.* FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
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
        $existing = $this->find($tourneeId, $arretId);
        if ($existing !== null) {
            return;
        }
        $this->run(
            'INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE lieu_id = VALUES(lieu_id), position = VALUES(position)',
            [$arretId, $this->entreprise(), $tourneeId, $lieuId, $position]
        );
    }

    public function setStatut(
        string $tourneeId,
        string $arretId,
        string $statut,
        ?string $arriveeReelle = null,
        ?string $finSurPlace = null,
        ?int $dureeS = null,
        ?string $motifEchec = null
    ): void {
        $this->run(
            'UPDATE arrets
             SET statut = ?,
                 arrivee_reelle = COALESCE(?, arrivee_reelle),
                 fin_sur_place = COALESCE(?, fin_sur_place),
                 duree_s = COALESCE(?, duree_s),
                 motif_echec = COALESCE(?, motif_echec)
             WHERE entreprise_id = ? AND tournee_id = ? AND id = ?',
            [$statut, $arriveeReelle, $finSurPlace, $dureeS, $motifEchec,
             $this->entreprise(), $tourneeId, $arretId]
        );
    }
}
