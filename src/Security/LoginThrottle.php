<?php
declare(strict_types=1);

namespace PrimeLogistics\Security;

/**
 * Limitation des tentatives de connexion, adossée à la table tentatives_connexion.
 * Audit SEC-10 : le blocage vise d'abord le couple (IP, e-mail) — un tiers ne
 * peut plus verrouiller le compte d'un collègue depuis une autre IP en 5 essais.
 * Seuils sur 15 minutes :
 *  - 5 échecs pour le même couple (IP, e-mail) ;
 *  - 20 échecs depuis la même IP, tous e-mails confondus (bourrage d'identifiants) ;
 *  - 50 échecs sur le même e-mail, toutes IP confondues (attaque distribuée).
 * Aucun mot de passe n'est jamais journalisé.
 */
final class LoginThrottle
{
    private const FENETRE_MINUTES = 15;
    private const MAX_ECHECS = 5;
    private const MAX_ECHECS_IP = 20;
    private const MAX_ECHECS_EMAIL = 50;

    public function __construct(private readonly \PDO $pdo)
    {
    }

    /** Lève DomainException avec le message utilisateur si la limite est atteinte. */
    public function verifier(?string $email, string $ip): void
    {
        $compte = $this->compter($email, $ip);
        if ($compte['couple'] >= self::MAX_ECHECS
            || $compte['ip'] >= self::MAX_ECHECS_IP
            || $compte['email'] >= self::MAX_ECHECS_EMAIL
        ) {
            throw new \DomainException('Trop de tentatives. Réessayez dans 15 minutes.');
        }
    }

    /** Échecs récents du couple (IP, e-mail). */
    public function echecs(?string $email, string $ip): int
    {
        return $this->compter($email, $ip)['couple'];
    }

    /** @return array{couple: int, ip: int, email: int} */
    private function compter(?string $email, string $ip): array
    {
        $statement = $this->pdo->prepare(
            'SELECT
                COALESCE(SUM(ip = ? AND email <=> ?), 0) AS couple,
                COALESCE(SUM(ip = ?), 0) AS par_ip,
                COALESCE(SUM(? IS NOT NULL AND email = ?), 0) AS par_email
             FROM tentatives_connexion
             WHERE reussie = 0
               AND cree_le > DATE_SUB(NOW(), INTERVAL ' . self::FENETRE_MINUTES . ' MINUTE)
               AND (ip = ? OR (? IS NOT NULL AND email = ?))'
        );
        $statement->execute([$ip, $email, $ip, $email, $email, $ip, $email, $email]);
        $ligne = $statement->fetch(\PDO::FETCH_ASSOC) ?: [];

        return [
            'couple' => (int) ($ligne['couple'] ?? 0),
            'ip' => (int) ($ligne['par_ip'] ?? 0),
            'email' => (int) ($ligne['par_email'] ?? 0),
        ];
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
