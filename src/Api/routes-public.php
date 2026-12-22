<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Security\RateLimiter;
use PrimeLogistics\Services\AddressSearchService;
use PrimeLogistics\Services\AuthService;
use PrimeLogistics\Services\Comptes\InscriptionService;
use PrimeLogistics\Services\Comptes\LiensMdp;
use PrimeLogistics\Services\Comptes\Siren;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpMultiClient;
use PrimeLogistics\Support\Logger;

/**
 * API sans session : inscription d'une entreprise et mot de passe oublié.
 * Inclus par public/api/index.php ; OriginGuard et limites de débit s'appliquent.
 * Aucune réponse ne révèle qu'une adresse e-mail existe.
 */

$pdoPublic = static function (): \PDO {
    if ((string) Config::get('db.name', '') === '') {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }

    return Database::get(Config::all());
};

$exigerInscriptionOuverte = static function (): void {
    if (Config::get('inscription.ouverte', false) !== true) {
        Response::error('INSCRIPTION_FERMEE', 'Les inscriptions ouvrent bientôt.', 403);
    }
};

$limiterParHeure = static function (Request $request, string $cle, int $max): void {
    // Fenêtre d'une heure tenue dans un cache fichier (le RateLimiter couvre la minute).
    $cache = new FileCache(__DIR__ . '/../../storage/cache/rate-limit-heure');
    $nom = $cle . ':' . $request->ip();
    $passages = $cache->get($nom);
    $passages = array_values(array_filter(is_array($passages) ? $passages : [], static fn ($t): bool => (int) $t > time() - 3600));
    if (count($passages) >= $max) {
        Response::error('RATE_LIMITED', 'Trop de demandes. Réessayez dans une heure.', 429);
    }
    $passages[] = time();
    $cache->set($nom, $passages, 3600);
};

$router->register('inscription.etat', static function (Request $request): void {
    Response::success(['ouverte' => Config::get('inscription.ouverte', false) === true]);
});

$router->register('inscription.siren', static function (Request $request) use ($exigerInscriptionOuverte): void {
    $exigerInscriptionOuverte();
    $siren = Siren::normaliser(is_string($request->json()['siren'] ?? null) ? $request->json()['siren'] : '');
    if (!Siren::valide($siren)) {
        Response::error('SIREN_INVALIDE', 'Ce numéro SIREN n’est pas valide.', 400);
    }
    $fiche = Siren::chercher($siren);
    Response::success(['trouve' => $fiche !== null, 'nom' => $fiche['nom'] ?? '', 'adresse' => $fiche['adresse'] ?? '']);
});

$router->register('inscription.adresse', static function (Request $request) use ($exigerInscriptionOuverte): void {
    $exigerInscriptionOuverte();
    $requete = is_string($request->json()['query'] ?? null) ? trim($request->json()['query']) : '';
    if (mb_strlen($requete) < 3 || mb_strlen($requete) > 200) {
        Response::success(['results' => []]);
    }
    $service = new AddressSearchService(
        new HttpMultiClient(),
        new FileCache(__DIR__ . '/../../storage/cache/search'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        [
            'ign' => (array) Config::get('ign', []),
            'photon' => (array) Config::get('photon', []),
            'search' => (array) Config::get('search', []),
        ]
    );
    try {
        $resultat = $service->search($requete, null);
    } catch (RuntimeException) {
        Response::success(['results' => []]);
    }
    Response::success(['results' => $resultat['results']]);
});

$router->register('inscription.envoyer', static function (Request $request) use ($exigerInscriptionOuverte, $pdoPublic): void {
    $exigerInscriptionOuverte();
    $saisie = $request->json();
    // Champ piège : un robot le remplit, une personne ne le voit pas.
    if (trim((string) (is_string($saisie['site_web'] ?? null) ? $saisie['site_web'] : '')) !== '') {
        Response::success(['id' => \PrimeLogistics\Repositories\Repository::uuid()]);
    }
    try {
        $id = (new InscriptionService($pdoPublic()))->demander($saisie, $request->ip());
    } catch (DomainException $erreur) {
        Response::error('INSCRIPTION_REFUSEE', $erreur->getMessage(), 400);
    }
    Response::success(['id' => $id]);
});

$router->register('inscription.renvoyer', static function (Request $request) use ($exigerInscriptionOuverte, $pdoPublic): void {
    $exigerInscriptionOuverte();
    $id = is_string($request->json()['id'] ?? null) ? $request->json()['id'] : '';
    try {
        (new InscriptionService($pdoPublic()))->renvoyer($id);
    } catch (DomainException $erreur) {
        Response::error('INSCRIPTION_REFUSEE', $erreur->getMessage(), 400);
    }
    Response::success(['envoye' => true]);
});

$router->register('inscription.valider', static function (Request $request) use ($exigerInscriptionOuverte, $pdoPublic): void {
    $exigerInscriptionOuverte();
    $corps = $request->json();
    $id = is_string($corps['id'] ?? null) ? $corps['id'] : '';
    $code = is_string($corps['code'] ?? null) ? (string) preg_replace('/\D+/', '', $corps['code']) : '';
    $pdo = $pdoPublic();
    try {
        $resultat = (new InscriptionService($pdo))->valider($id, $code);
    } catch (DomainException $erreur) {
        Response::error('CODE_REFUSE', $erreur->getMessage(), 400);
    }
    // La personne est connectée aussitôt.
    $jeton = bin2hex(random_bytes(32));
    (new SessionsRepository($pdo, $resultat['entreprise_id']))->create(
        AuthService::hash($jeton),
        $resultat['utilisateur_id'],
        AuthService::DUREE_JOURS,
        (string) ($_SERVER['HTTP_USER_AGENT'] ?? '')
    );
    AuthService::poserCookie($jeton);
    Response::success(['fin_le' => $resultat['fin_le'], 'essai_refuse' => $resultat['essai_refuse']]);
});

$router->register('auth.mdp.demander', static function (Request $request) use ($pdoPublic, $limiterParHeure): void {
    $limiterParHeure($request, 'mdp-demander', 5);
    $debut = microtime(true);
    $email = is_string($request->json()['email'] ?? null) ? mb_strtolower(trim($request->json()['email'])) : '';
    $envoi = null;
    if (filter_var($email, FILTER_VALIDATE_EMAIL)) {
        $pdo = $pdoPublic();
        $statement = $pdo->prepare('SELECT id, email FROM utilisateurs WHERE email = ? AND actif = 1 ORDER BY derniere_connexion DESC LIMIT 1');
        $statement->execute([$email]);
        $compte = $statement->fetch(PDO::FETCH_ASSOC);
        if ($compte !== false) {
            $envoi = static function () use ($pdo, $compte): void {
                try {
                    (new Courriels($pdo))->motDePasse((string) $compte['id'], (string) $compte['email'], 'oubli');
                } catch (Throwable $erreur) {
                    (new Logger(__DIR__ . '/../../storage/logs'))->log('error', 'Lien de mot de passe non envoyé', [
                        'type' => get_class($erreur),
                    ]);
                }
            };
        }
    }
    // Réponse identique, et aussi rapide, que le compte existe ou non : l'e-mail part
    // après la réponse ; si le serveur ne sait pas le faire, la durée est égalisée.
    $terminer = function_exists('fastcgi_finish_request') ? 'fastcgi_finish_request'
        : (function_exists('litespeed_finish_request') ? 'litespeed_finish_request' : null);
    if ($terminer !== null) {
        register_shutdown_function(static function () use ($terminer, $envoi): void {
            $terminer();
            if ($envoi !== null) {
                $envoi();
            }
        });
    } else {
        if ($envoi !== null) {
            $envoi();
        }
        usleep((int) max(0, (3.0 - (microtime(true) - $debut)) * 1_000_000));
    }
    Response::success(['demande' => true]);
});

$router->register('auth.mdp.lien', static function (Request $request) use ($pdoPublic, $limiterParHeure): void {
    $limiterParHeure($request, 'mdp-lien', 30);
    $jeton = is_string($request->json()['jeton'] ?? null) ? $request->json()['jeton'] : '';
    $compte = (new LiensMdp($pdoPublic()))->trouver($jeton);
    Response::success(['valide' => $compte !== null, 'email' => $compte['email'] ?? null]);
});

$router->register('auth.mdp.changer', static function (Request $request) use ($pdoPublic, $limiterParHeure): void {
    $limiterParHeure($request, 'mdp-changer', 5);
    $corps = $request->json();
    $jeton = is_string($corps['jeton'] ?? null) ? $corps['jeton'] : '';
    $motDePasse = is_string($corps['password'] ?? null) ? $corps['password'] : '';
    if (mb_strlen($motDePasse) < 10 || strlen($motDePasse) > AuthService::MDP_MAX_OCTETS) {
        Response::error('WEAK_PASSWORD', 'Le mot de passe doit faire au moins 10 caractères et 72 au maximum.', 400);
    }
    if (!(new LiensMdp($pdoPublic()))->consommer($jeton, $motDePasse)) {
        Response::error('LIEN_EXPIRE', 'Ce lien a expiré.', 410);
    }
    Response::success(['change' => true]);
});
