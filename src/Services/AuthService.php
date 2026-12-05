<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Security\LoginThrottle;

/**
 * Connexion, sessions et jeton CSRF (V1.2 M2).
 *
 * Session : jeton aléatoire de 32 octets dans le cookie `pl_session` (HttpOnly,
 * Secure hors localhost, SameSite=Lax, Path=/) ; seul son hash SHA-256 est en
 * base ; 30 jours glissants ; nouveau jeton à chaque connexion ; déconnexion
 * = suppression en base.
 *
 * CSRF : le jeton est dérivé du jeton de session (seul le serveur, porteur du
 * cookie, peut le recalculer) et exigé dans l'en-tête X-CSRF-Token pour toute
 * action qui écrit.
 */
final class AuthService
{
    public const COOKIE = 'pl_session';
    public const DUREE_JOURS = 30;
    public const DUREE_COURTE_HEURES = 12;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly LoginThrottle $throttle,
        private readonly string $userAgent = ''
    ) {
    }

    /** Établit la session et renvoie le profil complet ; lève DomainException sinon. */
    public function login(string $email, string $password, string $ip, bool $resterConnecte = true): array
    {
        $email = trim($email);
        $this->throttle->verifier($email, $ip);

        $statement = $this->pdo->prepare(
            'SELECT * FROM utilisateurs WHERE email = ? AND actif = 1 ORDER BY cree_le LIMIT 5'
        );
        $statement->execute([$email]);
        $users = $statement->fetchAll(\PDO::FETCH_ASSOC);

        $utilisateur = null;
        foreach ($users as $candidate) {
            if (password_verify($password, (string) $candidate['password_hash'])) {
                $utilisateur = $candidate;
                break;
            }
        }

        if ($utilisateur === null) {
            $this->throttle->enregistrer(null, $email, $ip, false);
            throw new \DomainException('E-mail ou mot de passe incorrect.');
        }

        // Rehash automatique si le coût par défaut a changé.
        if (password_needs_rehash((string) $utilisateur['password_hash'], PASSWORD_DEFAULT)) {
            $this->pdo->prepare('UPDATE utilisateurs SET password_hash = ? WHERE id = ?')
                ->execute([password_hash($password, PASSWORD_DEFAULT), $utilisateur['id']]);
        }

        $token = bin2hex(random_bytes(32));
        $sessions = new SessionsRepository($this->pdo, (string) $utilisateur['entreprise_id']);
        if ($resterConnecte) {
            $sessions->create(self::hash($token), (string) $utilisateur['id'], self::DUREE_JOURS, $this->userAgent);
        } else {
            $sessions->createHeures(self::hash($token), (string) $utilisateur['id'], self::DUREE_COURTE_HEURES, $this->userAgent);
        }

        $this->pdo->prepare(
            'UPDATE utilisateurs SET derniere_connexion = NOW() WHERE id = ?'
        )->execute([$utilisateur['id']]);
        $this->throttle->enregistrer((string) $utilisateur['entreprise_id'], $email, $ip, true);

        return [
            'token' => $token,
            'utilisateur' => $this->profil($utilisateur),
            'entreprise' => $this->entreprise((string) $utilisateur['entreprise_id']),
            'csrf' => self::csrf($token),
            'rester_connecte' => $resterConnecte,
        ];
    }

    /** Résout la session courante depuis le jeton de cookie ; null si invalide ou expirée. */
    public function resoudre(?string $token): ?array
    {
        if (!is_string($token) || $token === '' || !ctype_xdigit($token) || strlen($token) !== 64) {
            return null;
        }
        $sessions = new SessionsRepository($this->pdo, '');
        $session = $sessions->findValide(self::hash($token));
        if ($session === null) {
            return null;
        }
        // Glissement : uniquement pour les sessions persistantes (30 jours) ;
        // une session courte (12 h, « Rester connecté » décoché) reste bornée à 12 h.
        $persistante = (strtotime((string) $session['expire_le']) - strtotime((string) $session['derniere_activite'])) > 86400;
        $refreshCookie = $persistante && (time() - strtotime((string) $session['derniere_activite'])) > 3600;
        if ($refreshCookie) {
            $sessions->touch(self::hash($token));
        }

        $user = $this->pdo->prepare('SELECT * FROM utilisateurs WHERE id = ? AND actif = 1');
        $user->execute([$session['utilisateur_id']]);
        $utilisateur = $user->fetch(\PDO::FETCH_ASSOC);
        if ($utilisateur === false) {
            return null;
        }

        return [
            'token' => $token,
            'utilisateur' => $this->profil($utilisateur),
            'entreprise' => $this->entreprise((string) $utilisateur['entreprise_id']),
            'csrf' => self::csrf($token),
            'entreprise_id' => (string) $utilisateur['entreprise_id'],
            'refreshCookie' => $refreshCookie,
        ];
    }

    /** Déconnexion : suppression en base puis invalidation du cookie côté appelant. */
    public function deconnexion(?string $token): void
    {
        if (is_string($token) && $token !== '') {
            (new SessionsRepository($this->pdo, ''))->delete(self::hash($token));
        }
    }

    /**
     * Changement de mot de passe (première connexion ou après réinitialisation).
     * Vérifie le mot de passe actuel ; minimum 10 caractères ; supprime toutes
     * les autres sessions de l'utilisateur et garde la session courante.
     */
    public function changerMotDePasse(string $utilisateurId, string $actuel, string $nouveau, ?string $exceptTokenHash = null): void
    {
        if (mb_strlen($nouveau) < 10) {
            throw new \InvalidArgumentException('Au moins 10 caractères.');
        }
        $statement = $this->pdo->prepare('SELECT password_hash FROM utilisateurs WHERE id = ?');
        $statement->execute([$utilisateurId]);
        $hash = $statement->fetchColumn();
        if ($hash === false || !password_verify($actuel, (string) $hash)) {
            throw new \DomainException('Mot de passe actuel incorrect.');
        }
        $this->pdo->prepare(
            'UPDATE utilisateurs SET password_hash = ?, doit_changer_mdp = 0 WHERE id = ?'
        )->execute([password_hash($nouveau, PASSWORD_DEFAULT), $utilisateurId]);
        (new SessionsRepository($this->pdo, ''))->deleteAllForUser($utilisateurId, $exceptTokenHash);
    }

    /** Hash du jeton de session : seul celui-ci est stocké. */
    public static function hash(string $token): string
    {
        return hash('sha256', $token);
    }

    /** Jeton CSRF de session, dérivé du jeton brut (jamais stocké). */
    public static function csrf(string $token): string
    {
        return hash('sha256', 'pl-csrf|' . $token);
    }

    /** Options du cookie : HttpOnly, Secure hors localhost, SameSite=Lax, Path=/.
     * Expiration navigateur de 30 jours : la PWA iPhone garde la session à la
     * fermeture ; la base reste l'autorité (glissement horaire + expiration). */
    public static function optionsCookie(bool $persistant = true): array
    {
        $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            && !in_array($_SERVER['HTTP_HOST'] ?? '', ['127.0.0.1', 'localhost'], true);

        return [
            'expires' => $persistant ? (time() + self::DUREE_JOURS * 86400) : 0,
            'path' => '/',
            'domain' => '',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => 'Lax',
        ];
    }

    /** Envoie le cookie de session avec les options M2. */
    public static function poserCookie(string $token, bool $persistant = true): void
    {
        setcookie(self::COOKIE, $token, self::optionsCookie($persistant));
    }

    /** Retire le cookie côté navigateur. */
    public static function retirerCookie(): void
    {
        setcookie(self::COOKIE, '', [
            'expires' => time() - 3600,
            'path' => '/',
            'domain' => '',
            'secure' => false,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    private function profil(array $utilisateur): array
    {
        return [
            'id' => (string) $utilisateur['id'],
            'nom' => (string) $utilisateur['nom'],
            'email' => (string) $utilisateur['email'],
            'role' => (string) $utilisateur['role'],
            'doitChangerMdp' => (bool) $utilisateur['doit_changer_mdp'],
        ];
    }

    private function entreprise(string $entrepriseId): array
    {
        $entreprises = new EntreprisesRepository($this->pdo, $entrepriseId);
        $entreprise = $entreprises->find();
        if ($entreprise === null) {
            return ['id' => $entrepriseId, 'nom' => '', 'reglages' => []];
        }

        return [
            'id' => (string) $entreprise['id'],
            'nom' => (string) $entreprise['nom'],
            'reglages' => [
                'depotLabel' => $entreprise['depot_label'],
                'depotLat' => $entreprise['depot_lat'] !== null ? (float) $entreprise['depot_lat'] : null,
                'depotLng' => $entreprise['depot_lng'] !== null ? (float) $entreprise['depot_lng'] : null,
                'retourDepotDefaut' => (bool) $entreprise['retour_depot_defaut'],
                'dureeMagasinMin' => (int) $entreprise['duree_magasin_min'],
                'dureeBoutiqueMin' => (int) $entreprise['duree_boutique_min'],
                'heureDepartHabituelle' => $entreprise['heure_depart_habituelle'],
            ],
        ];
    }
}
