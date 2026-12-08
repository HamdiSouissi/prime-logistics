<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/** Abonnements Web Push des utilisateurs (chiffrement VAPID). */
class PushAbonnementsRepository extends Repository
{
    public function enregistrer(
        string $userId,
        string $endpoint,
        string $p256dh,
        string $auth,
        string $appareil,
        bool $echecs = true
    ): string {
        $existant = $this->fetchOne(
            'SELECT id FROM push_abonnements WHERE endpoint = ?',
            [$endpoint]
        );
        $echecsVal = $echecs ? 1 : 0;
        if ($existant !== null) {
            $id = (string) $existant['id'];
            $this->run(
                'UPDATE push_abonnements
                 SET entreprise_id = ?, user_id = ?, p256dh = ?, auth = ?, appareil = ?, echecs = ?, erreurs = 0, vu_le = NOW()
                 WHERE id = ?',
                [$this->entreprise(), $userId, $p256dh, $auth, mb_substr($appareil, 0, 80), $echecsVal, $id]
            );

            return $id;
        }

        $id = self::uuid();
        $this->run(
            'INSERT INTO push_abonnements (id, entreprise_id, user_id, endpoint, p256dh, auth, appareil, echecs, cree_le, vu_le, erreurs)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), 0)',
            [$id, $this->entreprise(), $userId, $endpoint, $p256dh, $auth, mb_substr($appareil, 0, 80), $echecsVal]
        );

        return $id;
    }

    public function supprimerParEndpoint(string $endpoint, ?string $userId = null): void
    {
        if ($userId !== null) {
            $this->run(
                'DELETE FROM push_abonnements WHERE entreprise_id = ? AND user_id = ? AND endpoint = ?',
                [$this->entreprise(), $userId, $endpoint]
            );

            return;
        }
        $this->run(
            'DELETE FROM push_abonnements WHERE entreprise_id = ? AND endpoint = ?',
            [$this->entreprise(), $endpoint]
        );
    }

    /** @return list<array<string, mixed>> */
    public function pourUtilisateur(string $userId): array
    {
        return $this->fetchAll(
            'SELECT id, user_id, endpoint, p256dh, auth, appareil, echecs, erreurs
             FROM push_abonnements
             WHERE entreprise_id = ? AND user_id = ?',
            [$this->entreprise(), $userId]
        );
    }

    /** @return list<array<string, mixed>> */
    public function pourEncadrementEchecs(string $exclureUserId): array
    {
        return $this->fetchAll(
            "SELECT p.id, p.user_id, p.endpoint, p.p256dh, p.auth, p.appareil, p.echecs, p.erreurs
             FROM push_abonnements p
             JOIN utilisateurs u ON u.id = p.user_id AND u.entreprise_id = p.entreprise_id
             WHERE p.entreprise_id = ?
               AND p.user_id <> ?
               AND p.echecs = 1
               AND u.actif = 1
               AND u.role IN ('admin', 'dispatcher')",
            [$this->entreprise(), $exclureUserId]
        );
    }

    public function marquerSucces(string $id): void
    {
        $this->run(
            'UPDATE push_abonnements SET erreurs = 0, vu_le = NOW() WHERE id = ?',
            [$id]
        );
    }

    public function marquerEchec(string $id): void
    {
        $this->run(
            'UPDATE push_abonnements SET erreurs = erreurs + 1 WHERE id = ?',
            [$id]
        );
        $this->run(
            'DELETE FROM push_abonnements WHERE id = ? AND erreurs >= 10',
            [$id]
        );
    }

    public function supprimer(string $id): void
    {
        $this->run('DELETE FROM push_abonnements WHERE id = ?', [$id]);
    }

    /**
     * Liste les abonnements de l'entreprise avec les infos utilisateur pour le diagnostic admin.
     *
     * @return list<array<string, mixed>>
     */
    public function listerPourDiagnostic(): array
    {
        return $this->fetchAll(
            'SELECT p.id, p.user_id, u.nom AS user_nom, u.role AS user_role,
                    p.endpoint, p.appareil, p.vu_le, p.erreurs
             FROM push_abonnements p
             JOIN utilisateurs u ON u.id = p.user_id AND u.entreprise_id = p.entreprise_id
             WHERE p.entreprise_id = ?
             ORDER BY u.nom ASC, p.vu_le DESC',
            [$this->entreprise()]
        );
    }
}
