<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * File d'événements terrain reçue par tours.sync. L'UUID fourni par le
 * téléphone est la clé primaire : déjà reçu = ignoré mais accusé (idempotence).
 */
final class EvenementsRepository extends Repository
{
    public function existe(string $id): bool
    {
        return $this->fetchOne(
            'SELECT id FROM evenements WHERE id = ? AND entreprise_id = ?',
            [$id, $this->entreprise()]
        ) !== null;
    }

    public function insert(string $id, ?string $tourneeId, string $type, ?array $contenu, ?string $heureTelephone): void
    {
        if ($this->existe($id)) {
            return;
        }
        $this->run(
            'INSERT INTO evenements (id, entreprise_id, tournee_id, type, contenu, heure_telephone)
             VALUES (?, ?, ?, ?, ?, ?)',
            [
                $id,
                $this->entreprise(),
                $tourneeId,
                $type,
                $contenu === null ? null : json_encode($contenu, JSON_UNESCAPED_UNICODE),
                $heureTelephone,
            ]
        );
    }

    /** Remplit utilisateur_id sur les événements récents d'une tournée. */
    public function setUtilisateur(string $id, string $utilisateurId): void
    {
        $this->run(
            'UPDATE evenements SET utilisateur_id = ? WHERE id = ? AND entreprise_id = ?',
            [$utilisateurId, $id, $this->entreprise()]
        );
    }
}
