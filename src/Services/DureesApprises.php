<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Repositories\LieuxRepository;

/**
 * Durées apprises par lieu (V1.2) : calculées sur le serveur à partir des
 * arrêts réels — médiane des 10 derniers passages, à partir de 3 passages.
 */
final class DureesApprises
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly LieuxRepository $lieux,
        private readonly string $entrepriseId
    ) {
    }

    /** Met à jour la durée apprise du lieu ; renvoie [duréeMin|null, nbPassages]. */
    public function majLieu(string $lieuId): array
    {
        $statement = $this->pdo->prepare(
            "SELECT a.duree_s FROM arrets a
             WHERE a.entreprise_id = ? AND a.lieu_id = ? AND a.statut = 'fait'
               AND a.duree_s IS NOT NULL
             ORDER BY a.fin_sur_place DESC
             LIMIT 10"
        );
        $statement->execute([$this->entrepriseId, $lieuId]);
        /** @var list<int> $durees */
        $durees = array_map('intval', $statement->fetchAll(\PDO::FETCH_COLUMN));
        $count = count($durees);
        if ($count < 3) {
            return [null, $count];
        }
        sort($durees);
        $milieu = intdiv($count, 2);
        $medianS = $count % 2 === 1
            ? $durees[$milieu]
            : (int) round(($durees[$milieu - 1] + $durees[$milieu]) / 2);

        $this->lieux->setDureeApprise($lieuId, $medianS > 0 ? (int) round($medianS / 60) : 0, $count);

        return [(int) round($medianS / 60), $count];
    }
}
