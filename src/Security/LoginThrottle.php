<?php
declare(strict_types=1);

namespace PrimeLogistics\Security;

/**
 * Limitation des tentatives de connexion, adossée à la table tentatives_connexion :
 * 5 échecs par e-mail OU par IP en 15 minutes bloquent l'envoi du formulaire.
 * Aucun mot de passe n'est jamais journalisé.
 */
final class LoginThrottle
{
    private const FENETRE_MINUTES = 15;
    private const MAX_ECHECS = 5;

    public function __construct(private readonly \PDO $pdo)
    {
    }

    /** Lève DomainException avec le message utilisateur si la limite est atteinte. */
    public function verifier(?string $email, string $ip): void
    {
        if ($this->echecs($email, $ip) >= self::MAX_ECHECS) {
            throw new \DomainException('Trop de tentatives. Réessayez dans 15 minutes.');
        }
    }

    public function echecs(?string $email, string $ip): int
    {
        $statement = $this->pdo->prepare(
            'SELECT COUNT(*) FROM tentatives_connexion
             WHERE reussie = 0
               AND cree_le > DATE_SUB(NOW(), INTERVAL ' . self::FENETRE_MINUTES . ' MINUTE)
               AND (ip = ? OR (? IS NOT NULL AND email = ?))'
        );
        $statement->execute([$ip, $email, $email]);

        return (int) $statement->fetchColumn();
    }

    public function enregistrer(?string $entrepriseId, ?string $email, string $ip, bool $reussie): void
    {
        $this->pdo->prepare(
            'INSERT INTO tentatives_connexion (entreprise_id, email, ip, reussie) VALUES (?, ?, ?, ?)'
        )->execute([$entrepriseId, $email, $ip, $reussie ? 1 : 0]);
    }

    /** Purge des tentatives de plus de 30 jours (script purge.php, M8). */
    public function purger(): void
    {
        $this->pdo->prepare(
            'DELETE FROM tentatives_connexion WHERE cree_le < DATE_SUB(NOW(), INTERVAL 30 DAY)'
        )->execute();
    }
}
