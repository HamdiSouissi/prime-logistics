<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Security\LoginThrottle;
use PrimeLogistics\Services\Forfaits\ForfaitService;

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
    /** Audit SEC-11 : durée de vie absolue d'une session, même glissante. */
    public const DUREE_ABSOLUE_JOURS = 90;
    /** Audit SEC-15 : bcrypt ignore tout au-delà de 72 octets. */
    public const MDP_MAX_OCTETS = 72;
    /** Hash bcrypt factice : password_verify à coût constant quand l'e-mail est inconnu. */
    private const HASH_FACTICE = '$2y$10$7.QHeAFVtm9sVd1KVENJMO3vk8sQ9aPSJBjPH0Yh/cq35feNmzvDK';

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
        if (strlen($password) <= self::MDP_MAX_OCTETS) {
            foreach ($users as $candidate) {
                if (password_verify($password, (string) $candidate['password_hash'])) {
                    $utilisateur = $candidate;
                    break;
                }
            }
        }
        if ($users === []) {
            // Audit SEC-15 : même temps de réponse qu'un e-mail existant (pas d'oracle).
            password_verify($password, self::HASH_FACTICE);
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
            'utilisateur' => $this->profil($utilisateur)
                + ((int) ($utilisateur['proprietaire'] ?? 0) === 1 ? ['proprietaire' => true] : []),
            'entreprise' => $this->avecForfait(
                $this->entreprise((string) $utilisateur['entreprise_id']),
                (string) $utilisateur['role']
            ),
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
        $tokenHash = self::hash($token);
        $sessions = new SessionsRepository($this->pdo, '');
        $session = $sessions->findValide($tokenHash);
        if ($session === null) {
            return null;
        }
        $now = time();
        $derniereActivite = strtotime((string) $session['derniere_activite']);
        $ageActivite = $derniereActivite !== false ? ($now - $derniereActivite) : 0;
        // Glissement : uniquement pour les sessions persistantes (30 jours) ;
        // une session courte (12 h, « Rester connecté » décoché) reste bornée à 12 h.
        $persistante = $derniereActivite !== false && (strtotime((string) $session['expire_le']) - $derniereActivite) > 86400;
        // Aucune écriture en base à chaque requête : mise à jour au plus une fois toutes les 5 min.
        if ($ageActivite >= 300) {
            $sessions->touchActivite($tokenHash, $persistante);
        }
        $refreshCookie = $persistante && $ageActivite > 3600;

        $utilisateur = [
            'id' => $session['utilisateur_id'],
            'nom' => $session['nom'],
            'email' => $session['email'],
            'role' => $session['role'],
            'doit_changer_mdp' => $session['doit_changer_mdp'],
            'entreprise_id' => $session['entreprise_id'],
        ];
        $entreprise = [
            'id' => (string) $session['entreprise_id'],
            'nom' => (string) ($session['entreprise_nom'] ?? ''),
            'reglages' => [
                'depotLabel' => $session['depot_label'] ?? null,
                'depotLat' => ($session['depot_lat'] ?? null) !== null ? (float) $session['depot_lat'] : null,
                'depotLng' => ($session['depot_lng'] ?? null) !== null ? (float) $session['depot_lng'] : null,
                'retourDepotDefaut' => (bool) ($session['retour_depot_defaut'] ?? false),
                'dureeMagasinMin' => (int) ($session['duree_magasin_min'] ?? 20),
                'dureeBoutiqueMin' => (int) ($session['duree_boutique_min'] ?? 10),
                'heureDepartHabituelle' => $session['heure_depart_habituelle'] ?? null,
            ],
        ];
        $profilReel = $this->profil($utilisateur);

        $resultat = [
            'token' => $token,
            'utilisateur' => $profilReel,
            'entreprise' => $entreprise,
            'csrf' => self::csrf($token),
            'entreprise_id' => (string) $session['entreprise_id'],
            'refreshCookie' => $refreshCookie,
            'reel' => $profilReel,
            'apercu' => null,
        ];

        // V1.3.1 « Voir en tant que » : la session affiche un autre compte, en lecture seule.
        // Les droits sont revérifiés à chaque requête (rôle, entreprise, compte actif).
        $apercuRaw = $session['apercu_utilisateur_id'] ?? null;
        $apercuId = is_string($apercuRaw) && $apercuRaw !== '' ? $apercuRaw : null;
        if ($apercuId !== null) {
            $cible = $this->compteVisible($utilisateur, $apercuId);
            if ($cible === null) {
                $sessions->ecrireApercu($tokenHash, null);
            } else {
                $profilCible = $this->profil($cible);
                $profilCible['doitChangerMdp'] = false;
                $resultat['utilisateur'] = $profilCible;
                $resultat['apercu'] = [
                    'par' => $profilReel,
                    'compte' => $profilCible,
                ];
            }
        }

        // V1.7 : ligne d'abonnement (lue avec la session) et résumé selon le rôle affiché.
        $resultat['forfaitLigne'] = $this->ligneForfait($session);
        $resultat['entreprise']['forfait'] = ForfaitService::pourRole(
            ForfaitService::resume($resultat['forfaitLigne']),
            (string) $resultat['utilisateur']['role']
        );

        return $resultat;
    }

    /** Abonnement lu avec la session ; sans ligne, l'entreprise est « interne ». */
    private function ligneForfait(array $session): array
    {
        $entrepriseId = (string) $session['entreprise_id'];
        if (($session['abo_entreprise_id'] ?? null) === null) {
            if (array_key_exists('abo_entreprise_id', $session)) {
                ForfaitService::journaliserSansLigne($entrepriseId);
            }

            return ForfaitService::ligneInterne($entrepriseId);
        }

        return ['entreprise_id' => $entrepriseId] + $session;
    }

    /** Ajoute l'état du forfait (avec la consommation) à l'entreprise renvoyée au client. */
    public function avecForfait(array $entreprise, string $role): array
    {
        $etat = (new ForfaitService($this->pdo))->etat((string) $entreprise['id']);
        $entreprise['forfait'] = ForfaitService::pourRole($etat, $role);
        $entreprise['legal'] = array_intersect_key(
            (array) Config::get('legal', []),
            ['cgv' => true, 'confidentialite' => true, 'mentions' => true]
        );

        return $entreprise;
    }

    /** Qui peut voir l'application en tant que qui : l'admin tous les rôles, le dispatcher les chauffeurs. */
    public static function peutVoirEnTantQue(string $roleReel, string $roleCible): bool
    {
        return match ($roleReel) {
            'admin' => in_array($roleCible, ['admin', 'dispatcher', 'chauffeur', 'preparateur'], true),
            'dispatcher' => $roleCible === 'chauffeur',
            default => false,
        };
    }

    /** Compte cible s'il est actif, de la même entreprise, autre que soi et permis ; sinon null. */
    private function compteVisible(array $reel, string $cibleId): ?array
    {
        if ($cibleId === (string) $reel['id']) {
            return null;
        }
        $statement = $this->pdo->prepare(
            'SELECT * FROM utilisateurs WHERE id = ? AND entreprise_id = ? AND actif = 1'
        );
        $statement->execute([$cibleId, $reel['entreprise_id']]);
        $cible = $statement->fetch(\PDO::FETCH_ASSOC);
        if ($cible === false || !self::peutVoirEnTantQue((string) $reel['role'], (string) $cible['role'])) {
            return null;
        }

        return $cible;
    }

    /** Comptes que la personne connectée (réelle) peut afficher, triés par rôle puis nom. */
    public function comptesVisibles(array $reel): array
    {
        $statement = $this->pdo->prepare(
            "SELECT id, nom, email, role FROM utilisateurs
             WHERE entreprise_id = ? AND actif = 1 AND id <> ?
             ORDER BY FIELD(role, 'chauffeur', 'preparateur', 'dispatcher', 'admin'), nom"
        );
        $statement->execute([$reel['entreprise_id'], $reel['id']]);
        $comptes = [];
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $u) {
            if (self::peutVoirEnTantQue((string) $reel['role'], (string) $u['role'])) {
                $comptes[] = [
                    'id' => (string) $u['id'],
                    'nom' => (string) $u['nom'],
                    'email' => (string) $u['email'],
                    'role' => (string) $u['role'],
                ];
            }
        }

        return $comptes;
    }

    /** Démarre l'aperçu ; lève DomainException si le compte n'est pas permis. */
    public function demarrerApercu(string $token, string $reelId, string $cibleId): void
    {
        $statement = $this->pdo->prepare('SELECT * FROM utilisateurs WHERE id = ? AND actif = 1');
        $statement->execute([$reelId]);
        $reel = $statement->fetch(\PDO::FETCH_ASSOC);
        if ($reel === false || $this->compteVisible($reel, $cibleId) === null) {
            throw new \DomainException('Vous ne pouvez pas afficher ce compte.');
        }
        (new SessionsRepository($this->pdo, ''))->ecrireApercu(self::hash($token), $cibleId);
    }

    /** Termine l'aperçu : la session redevient celle de la personne connectée. */
    public function arreterApercu(string $token): void
    {
        (new SessionsRepository($this->pdo, ''))->ecrireApercu(self::hash($token), null);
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
        if (strlen($nouveau) > self::MDP_MAX_OCTETS) {
            throw new \InvalidArgumentException('72 caractères au maximum.');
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

    /**
     * Rotation du jeton (audit SEC-11) : nouvelle session pour le même compte et
     * la même durée restante, l'ancienne est supprimée. Renvoie le nouveau jeton.
     */
    public function tournerJeton(string $ancienToken, string $utilisateurId): string
    {
        $sessions = new SessionsRepository($this->pdo, '');
        $nouveau = bin2hex(random_bytes(32));
        $sessions->rotate(self::hash($ancienToken), self::hash($nouveau), $utilisateurId);

        return $nouveau;
    }

    /** Options du cookie : HttpOnly, Secure dès que le visiteur est en HTTPS
     * (y compris derrière un proxy/tunnel qui termine TLS — audit SEC-03),
     * SameSite=Lax, Path=/. Expiration navigateur de 30 jours : la PWA iPhone
     * garde la session ; la base reste l'autorité (glissement + expiration). */
    public static function optionsCookie(bool $persistant = true): array
    {
        $local = in_array(strtolower(explode(':', (string) ($_SERVER['HTTP_HOST'] ?? ''))[0]), ['127.0.0.1', 'localhost'], true);
        $secure = !$local && Request::estHttps();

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
        // Mêmes attributs que la pose (Secure compris), sinon le navigateur garde le cookie.
        setcookie(self::COOKIE, '', ['expires' => time() - 3600] + self::optionsCookie());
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
