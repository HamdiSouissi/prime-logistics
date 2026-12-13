<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/** Notifications chauffeur en base (planification, modification, suppression). */
final class NotificationsRepository extends Repository
{
    public function entrepriseId(): string
    {
        return $this->entreprise();
    }

    public function creer(
        string $userId,
        string $type,
        ?string $affectationId,
        string $dateTournee,
        string $message
    ): string {
        $id = self::uuid();
        $this->run(
            'INSERT INTO notifications (id, entreprise_id, user_id, type, affectation_id, date_tournee, message)
             VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$id, $this->entreprise(), $userId, $type, $affectationId, $dateTournee, mb_substr($message, 0, 255)]
        );

        return $id;
    }

    /** @return list<array<string, mixed>> */
    public function nonLues(string $userId, int $limit = 30): array
    {
        $limit = max(1, min(100, $limit));

        return $this->fetchAll(
            "SELECT id, type, affectation_id, date_tournee, message, cree_le
             FROM notifications
             WHERE entreprise_id = ? AND user_id = ? AND lu_le IS NULL
             ORDER BY cree_le ASC
             LIMIT $limit",
            [$this->entreprise(), $userId]
        );
    }

    public function compterNonLues(string $userId): int
    {
        $row = $this->fetchOne(
            'SELECT COUNT(*) AS total FROM notifications WHERE entreprise_id = ? AND user_id = ? AND lu_le IS NULL',
            [$this->entreprise(), $userId]
        );

        return (int) ($row['total'] ?? 0);
    }

    public function marquerLue(string $id, string $userId): bool
    {
        $stmt = $this->run(
            'UPDATE notifications SET lu_le = NOW() WHERE entreprise_id = ? AND id = ? AND user_id = ? AND lu_le IS NULL',
            [$this->entreprise(), $id, $userId]
        );

        return $stmt->rowCount() > 0;
    }

    public function marquerToutesLues(string $userId): int
    {
        $stmt = $this->run(
            'UPDATE notifications SET lu_le = NOW() WHERE entreprise_id = ? AND user_id = ? AND lu_le IS NULL',
            [$this->entreprise(), $userId]
        );

        return $stmt->rowCount();
    }
}
