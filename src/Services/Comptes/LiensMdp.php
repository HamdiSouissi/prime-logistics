<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Comptes;

use PrimeLogistics\Repositories\Repository;

/**
 * Liens de mot de passe à usage unique : seule l'empreinte du jeton est en base.
 * Invitation : 7 jours. Oubli et administration : 1 heure.
 * Un nouveau lien annule le précédent du même compte.
 */
final class LiensMdp
{
    private const DUREES_S = ['invitation' => 604800, 'oubli' => 3600, 'administration' => 3600];

    public function __construct(private readonly \PDO $pdo)
    {
    }

    public function creer(string $utilisateurId, string $origine): string
    {
        $duree = self::DUREES_S[$origine] ?? 3600;
        $jeton = bin2hex(random_bytes(32));
        $this->pdo->prepare('DELETE FROM liens_mdp WHERE utilisateur_id = ? AND utilise_le IS NULL')
            ->execute([$utilisateurId]);
        $this->pdo->prepare('INSERT INTO liens_mdp (token_hash, utilisateur_id, origine, expire_le) VALUES (?, ?, ?, ?)')
            ->execute([hash('sha256', $jeton), $utilisateurId, $origine, date('Y-m-d H:i:s', time() + $duree)]);

        return $jeton;
    }

    /** Compte visé par un lien encore valable, sinon null. */
    public function trouver(string $jeton, bool $verrou = false): ?array
    {
        if (preg_match('/^[0-9a-f]{64}$/', $jeton) !== 1) {
            return null;
        }
        $statement = $this->pdo->prepare(
            'SELECT u.id, u.email, u.nom, u.entreprise_id
             FROM liens_mdp l JOIN utilisateurs u ON u.id = l.utilisateur_id
             WHERE l.token_hash = ? AND l.utilise_le IS NULL AND l.expire_le > ? AND u.actif = 1'
            . ($verrou ? ' FOR UPDATE' : '')
        );
        $statement->execute([hash('sha256', $jeton), date('Y-m-d H:i:s')]);
        $compte = $statement->fetch(\PDO::FETCH_ASSOC);

        return $compte === false ? null : $compte;
    }

    /** Change le mot de passe, consomme le lien et ferme toutes les sessions. */
    public function consommer(string $jeton, string $motDePasse): bool
    {
        return Repository::enTransaction($this->pdo, function () use ($jeton, $motDePasse): bool {
            $compte = $this->trouver($jeton, true);
            if ($compte === null) {
                return false;
            }
            $this->pdo->prepare('UPDATE utilisateurs SET password_hash = ?, doit_changer_mdp = 0 WHERE id = ?')
                ->execute([password_hash($motDePasse, PASSWORD_DEFAULT), $compte['id']]);
            $this->pdo->prepare('UPDATE liens_mdp SET utilise_le = ? WHERE token_hash = ?')
                ->execute([date('Y-m-d H:i:s'), hash('sha256', $jeton)]);
            $this->pdo->prepare('DELETE FROM sessions WHERE utilisateur_id = ?')->execute([$compte['id']]);

            return true;
        });
    }
}
