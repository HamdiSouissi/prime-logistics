<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Sessions : seul le hash SHA-256 du jeton est en base ; 30 jours glissants.
 * La table sessions n'a pas de colonne entreprise_id (le jeton est unique) :
 * requêtes directes, l'isolation passe par l'utilisateur et son entreprise.
 */
final class SessionsRepository
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly string $entrepriseId
    ) {
    }

    public function create(string $tokenHash, string $utilisateurId, int $dureeJours, string $userAgent): void
    {
        $statement = $this->pdo->prepare(
            'INSERT INTO sessions (id, token_hash, utilisateur_id, user_agent, expire_le)
             VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))'
        );
        $statement->execute([
            Repository::uuid(),
            $tokenHash,
            $utilisateurId,
            mb_substr($userAgent, 0, 180),
            $dureeJours,
        ]);
    }

    public function createHeures(string $tokenHash, string $utilisateurId, int $dureeHeures, string $userAgent): void
    {
        $statement = $this->pdo->prepare(
            'INSERT INTO sessions (id, token_hash, utilisateur_id, user_agent, expire_le)
             VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))'
        );
        $statement->execute([
            Repository::uuid(),
            $tokenHash,
            $utilisateurId,
            mb_substr($userAgent, 0, 180),
            $dureeHeures,
        ]);
    }

    /** Session valide, avec l'utilisateur, son entreprise et l'éventuel aperçu, en une requête. */
    public function findValide(string $tokenHash): ?array
    {
        $baseSelect = 'SELECT s.id, s.utilisateur_id, s.derniere_activite, s.expire_le,
                    %s
                    u.nom, u.email, u.role, u.actif, u.doit_changer_mdp, u.entreprise_id,
                    e.nom AS entreprise_nom, e.depot_label, e.depot_lat, e.depot_lng,
                    e.retour_depot_defaut, e.duree_magasin_min, e.duree_boutique_min, e.heure_depart_habituelle
             FROM sessions s
             JOIN utilisateurs u ON u.id = s.utilisateur_id
             JOIN entreprises e ON e.id = u.entreprise_id
             WHERE s.token_hash = ? AND s.expire_le > NOW() AND u.actif = 1
               AND s.cree_le > DATE_SUB(NOW(), INTERVAL ? DAY)
             LIMIT 1';
        try {
            $statement = $this->pdo->prepare(sprintf($baseSelect, 's.apercu_utilisateur_id,'));
            // Audit SEC-11 : au-delà de 90 jours après la connexion, la session expire même glissante.
            $statement->execute([$tokenHash, \PrimeLogistics\Services\AuthService::DUREE_ABSOLUE_JOURS]);
            $row = $statement->fetch(\PDO::FETCH_ASSOC);
        } catch (\PDOException) {
            // Repli si la migration 005 (colonne apercu_utilisateur_id) n'a pas encore tourné.
            $statement = $this->pdo->prepare(sprintf($baseSelect, 'NULL AS apercu_utilisateur_id,'));
            $statement->execute([$tokenHash, \PrimeLogistics\Services\AuthService::DUREE_ABSOLUE_JOURS]);
            $row = $statement->fetch(\PDO::FETCH_ASSOC);
        }

        return $row === false ? null : $row;
    }

    /** Met à jour la dernière activité (et glisse de 30 jours si la session est persistante). */
    public function touchActivite(string $tokenHash, bool $glisserExpiration): void
    {
        if ($glisserExpiration) {
            $this->touch($tokenHash);

            return;
        }
        $this->pdo->prepare(
            'UPDATE sessions SET derniere_activite = NOW() WHERE token_hash = ?'
        )->execute([$tokenHash]);
    }

    /** Glissement : 30 jours à partir de l'activité la plus récente. */
    public function touch(string $tokenHash): void
    {
        $this->pdo->prepare(
            'UPDATE sessions
             SET derniere_activite = NOW(),
                 expire_le = DATE_ADD(NOW(), INTERVAL 30 DAY)
             WHERE token_hash = ?'
        )->execute([$tokenHash]);
    }

    /**
     * Audit SEC-11 : remplace le hash du jeton d'une session (rotation) en
     * conservant sa durée, sa date de création et l'éventuel aperçu.
     */
    public function rotate(string $ancienHash, string $nouveauHash, string $utilisateurId): void
    {
        $this->pdo->prepare(
            'UPDATE sessions SET token_hash = ?, derniere_activite = NOW()
             WHERE token_hash = ? AND utilisateur_id = ?'
        )->execute([$nouveauHash, $ancienHash, $utilisateurId]);
    }

    public function delete(string $tokenHash): void
    {
        $this->pdo->prepare('DELETE FROM sessions WHERE token_hash = ?')->execute([$tokenHash]);
    }

    /**
     * Supprime toutes les sessions d'un utilisateur, sauf éventuellement celle
     * dont le hash est passé (changement de mot de passe : la session courante
     * survit ; réinitialisation / désactivation : tout est supprimé).
     */
    public function deleteAllForUser(string $utilisateurId, ?string $exceptHash = null): void
    {
        if ($exceptHash !== null) {
            $this->pdo->prepare(
                'DELETE FROM sessions WHERE utilisateur_id = ? AND token_hash <> ?'
            )->execute([$utilisateurId, $exceptHash]);

            return;
        }
        $this->pdo->prepare('DELETE FROM sessions WHERE utilisateur_id = ?')->execute([$utilisateurId]);
    }

    /**
     * V1.3.1 « Voir en tant que » : compte affiché par cette session (null = soi-même).
     * Sans la migration 005, la colonne manque : on répond null sans rien casser.
     */
    public function lireApercu(string $tokenHash): ?string
    {
        try {
            $statement = $this->pdo->prepare('SELECT apercu_utilisateur_id FROM sessions WHERE token_hash = ? LIMIT 1');
            $statement->execute([$tokenHash]);
            $valeur = $statement->fetchColumn();
        } catch (\PDOException) {
            return null;
        }

        return is_string($valeur) && $valeur !== '' ? $valeur : null;
    }

    /** Fixe (ou retire avec null) le compte affiché par cette session. */
    public function ecrireApercu(string $tokenHash, ?string $utilisateurId): void
    {
        $this->pdo->prepare('UPDATE sessions SET apercu_utilisateur_id = ? WHERE token_hash = ?')
            ->execute([$utilisateurId, $tokenHash]);
    }

    public function deleteExpired(): void
    {
        $this->pdo->prepare('DELETE FROM sessions WHERE expire_le <= NOW()')->execute();
    }
}
