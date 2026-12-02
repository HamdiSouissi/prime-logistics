<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class PausesRepository extends Repository
{
    public function find(string $tourneeId, string $pauseId): ?array
    {
        return $this->fetchOne(
            'SELECT p.* FROM pauses p
             WHERE p.entreprise_id = ? AND p.tournee_id = ? AND p.id = ?',
            [$this->entreprise(), $tourneeId, $pauseId]
        );
    }

    public function upsert(string $tourneeId, string $pauseId, string $motif, string $debut): void
    {
        if ($this->find($tourneeId, $pauseId) !== null) {
            return;
        }
        $this->run(
            'INSERT INTO pauses (id, entreprise_id, tournee_id, motif, debut)
             VALUES (?, ?, ?, ?, ?)',
            [$pauseId, $this->entreprise(), $tourneeId, $motif, $debut]
        );
    }

    public function setFin(string $tourneeId, string $pauseId, string $fin, int $dureeS): void
    {
        $this->run(
            'UPDATE pauses SET fin = ?, duree_s = ? WHERE entreprise_id = ? AND tournee_id = ? AND id = ?',
            [$fin, $dureeS, $this->entreprise(), $tourneeId, $pauseId]
        );
    }
}
