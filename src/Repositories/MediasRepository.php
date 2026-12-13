<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Dépôt des médias (photos et signatures) — V1.4.
 */
final class MediasRepository extends Repository
{
    public function trouverParId(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM medias WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    /**
     * Déclare une liste de médias (INSERT IGNORE : idempotent, chemin NULL tant que le fichier n'est pas reçu).
     *
     * @param list<array<string, mixed>> $medias
     */
    public function declarerLot(array $medias, ?string $livraisonId, ?string $chargementId): void
    {
        foreach ($medias as $m) {
            $this->run(
                'INSERT IGNORE INTO medias
                    (id, entreprise_id, livraison_id, chargement_id, etape, action, type, temperature, pris_le, lat, lng)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $m['id'],
                    $this->entreprise(),
                    $livraisonId,
                    $chargementId,
                    $m['etape'],
                    $m['action'],
                    $m['type'],
                    $m['temperature'],
                    $m['pris_le'],
                    $m['lat'],
                    $m['lng'],
                ]
            );
        }
    }

    /** @return array<string, bool> */
    public function idsDeclaresPourLivraison(string $livraisonId): array
    {
        $rows = $this->fetchAll(
            'SELECT id FROM medias WHERE entreprise_id = ? AND livraison_id = ?',
            [$this->entreprise(), $livraisonId]
        );
        $set = [];
        foreach ($rows as $row) {
            $set[(string) $row['id']] = true;
        }

        return $set;
    }

    /** @return list<array<string, mixed>> */
    public function listerPourLivraison(string $livraisonId): array
    {
        return $this->fetchAll(
            'SELECT id, etape, action, type, temperature, pris_le, recu_le
             FROM medias
             WHERE entreprise_id = ? AND livraison_id = ?
             ORDER BY pris_le ASC',
            [$this->entreprise(), $livraisonId]
        );
    }

    /** @return list<array<string, mixed>> */
    public function listerPourChargement(string $chargementId): array
    {
        return $this->fetchAll(
            'SELECT id, etape, action, type, temperature, pris_le, recu_le
             FROM medias
             WHERE entreprise_id = ? AND chargement_id = ?
             ORDER BY pris_le ASC',
            [$this->entreprise(), $chargementId]
        );
    }

    public function marquerRecu(string $id, string $chemin, int $octets): void
    {
        $this->run(
            'UPDATE medias
             SET chemin = ?, octets = ?, recu_le = NOW()
             WHERE entreprise_id = ? AND id = ?',
            [$chemin, $octets, $this->entreprise(), $id]
        );
    }

    /**
     * Supprime les médias non encore reçus (recu_le IS NULL) d'un parent qui ne figurent plus dans $idsGardes.
     *
     * @param list<string> $idsGardes
     */
    public function retirerNonRecusAbsents(?string $livraisonId, ?string $chargementId, array $idsGardes): int
    {
        if ($livraisonId !== null) {
            $col = 'livraison_id';
            $parentId = $livraisonId;
        } elseif ($chargementId !== null) {
            $col = 'chargement_id';
            $parentId = $chargementId;
        } else {
            return 0;
        }

        $ids = array_values(array_unique(array_filter(
            array_map(static fn (mixed $v): string => (string) $v, $idsGardes),
            static fn (string $v): bool => $v !== ''
        )));

        if ($ids === []) {
            return $this->run(
                "DELETE FROM medias WHERE entreprise_id = ? AND $col = ? AND recu_le IS NULL",
                [$this->entreprise(), $parentId]
            )->rowCount();
        }

        $marques = implode(', ', array_fill(0, count($ids), '?'));
        return $this->run(
            "DELETE FROM medias WHERE entreprise_id = ? AND $col = ? AND recu_le IS NULL AND id NOT IN ($marques)",
            [$this->entreprise(), $parentId, ...$ids]
        )->rowCount();
    }
}
