<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Http\Router;
use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Security\LoginThrottle;
use PrimeLogistics\Security\OriginGuard;
use PrimeLogistics\Security\RateLimiter;
use PrimeLogistics\Security\Roles;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\AuthService;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Services\AddressScanService;
use PrimeLogistics\Services\ScheduleFileService;
use PrimeLogistics\Services\AddressSearchService;
use PrimeLogistics\Services\AiServiceFactory;
use PrimeLogistics\Services\ExplicitAddressResolver;
use PrimeLogistics\Services\GeminiClient;
use PrimeLogistics\Services\NominatimClient;
use PrimeLogistics\Services\PhotonClient;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\Prediction\LegTimer;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Services\TextSanitizer;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Services\TrafficQuota;
use PrimeLogistics\Services\TrafficUnavailableException;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Services\UnreachableStopException;
use PrimeLogistics\Support\AiRequestJournal;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClient;
use PrimeLogistics\Support\HttpMultiClient;
use PrimeLogistics\Support\Logger;

/**
 * API — connexion, session, mot de passe et « Voir en tant que ».
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// Connexion : nouveau jeton à chaque fois, cookie pl_session HttpOnly.
$router->register('auth.login', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $payload = $request->json();
    $email = is_string($payload['email'] ?? null) ? trim((string) $payload['email']) : '';
    $password = is_string($payload['password'] ?? null) ? (string) $payload['password'] : '';
    $resterConnecte = array_key_exists('rester_connecte', $payload) ? (bool) $payload['rester_connecte'] : true;
    if ($email === '' || $password === '') {
        Response::error('INVALID_LOGIN', 'Renseignez votre e-mail et votre mot de passe.', 400);
    }
    if (strlen($password) > AuthService::MDP_MAX_OCTETS) {
        Response::error('LOGIN_REFUSED', 'E-mail ou mot de passe incorrect.', 401);
    }
    try {
        $result = $auth->login($email, $password, $request->ip(), $resterConnecte);
    } catch (DomainException $error) {
        Response::error('LOGIN_REFUSED', $error->getMessage(), 401);
    }
    // Audit SEC-11 : une nouvelle connexion révoque l'éventuelle session précédente de ce navigateur.
    $ancien = $request->cookie(AuthService::COOKIE);
    if ($ancien !== null && $ancien !== $result['token']) {
        $auth->deconnexion($ancien);
    }
    AuthService::poserCookie($result['token'], $resterConnecte);
    $domicile = null;
    $entrepriseId = (string) ($result['entreprise']['id'] ?? '');
    $userId = (string) ($result['utilisateur']['id'] ?? '');
    if ($entrepriseId !== '' && $userId !== '') {
        $domicile = (new UtilisateursRepository(Database::get(Config::all()), $entrepriseId))->domicileDe($userId);
    }
    Response::success([
        'utilisateur' => $result['utilisateur'],
        'entreprise' => $result['entreprise'],
        'csrf' => $result['csrf'],
        'domicile' => $domicile,
    ]);
});

// Déconnexion : suppression en base + invalidation du cookie.
// Audit SEC-09 : jeton CSRF exigé quand la session est valide ; si elle a déjà
// expiré, on retire quand même le cookie (aucune 401 qui le laisserait en place).
$router->register('auth.logout', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    $session = $auth === null ? null : $auth->resoudre($request->cookie(AuthService::COOKIE));
    if ($auth !== null && $session !== null) {
        verifieCsrf($session, $request);
        $payload = $request->json();
        $pushEndpoint = is_string($payload['push_endpoint'] ?? null) ? trim((string) $payload['push_endpoint']) : '';
        if ($pushEndpoint !== '' && ($session['apercu'] ?? null) === null) {
            try {
                $pdo = Database::get(Config::all());
                (new PushAbonnementsRepository($pdo, (string) $session['entreprise_id']))
                    ->supprimerParEndpoint($pushEndpoint, (string) $session['reel']['id']);
            } catch (\Throwable) {
                // La déconnexion reste prioritaire.
            }
        }
        $auth->deconnexion($session['token']);
    }
    AuthService::retirerCookie();
    Response::success(['loggedOut' => true]);
});

// Profil courant : utilisateur, rôle, entreprise, réglages, jeton CSRF.
$router->register('auth.me', static function (Request $request) use ($buildAuth, &$sessionCourante): void {
    if ($sessionCourante !== null) {
        $session = $sessionCourante;
    } else {
        $auth = $buildAuth();
        if ($auth === null) {
            Response::success(['sansCompte' => true]); // Mode V1.1 : pas de session.
        }
        $session = authentifie($auth, $request);
        $sessionCourante = $session;
    }
    $domicile = null;
    if (($session['apercu'] ?? null) === null) {
        $domicile = (new UtilisateursRepository(Database::get(Config::all()), (string) $session['entreprise_id']))
            ->domicileDe((string) $session['reel']['id']);
    }
    // V1.7 : état du forfait avec la consommation.
    $entreprise = $session['entreprise'];
    $authForfait = $buildAuth();
    if ($authForfait !== null) {
        $entreprise = $authForfait->avecForfait($entreprise, (string) $session['utilisateur']['role']);
    }
    $utilisateur = $session['utilisateur'];
    if (($session['apercu'] ?? null) === null && $authForfait !== null
        && \PrimeLogistics\Services\Administration\Administration::estProprietaire(Database::get(Config::all()), (string) $session['reel']['id'])
    ) {
        $utilisateur['proprietaire'] = true;
    }
    Response::success([
        'utilisateur' => $utilisateur,
        'entreprise' => $entreprise,
        'csrf' => $session['csrf'],
        'apercu' => $session['apercu'] ?? null,
        'domicile' => $domicile,
    ]);
});

// V1.3.1 « Voir en tant que » : comptes visibles par la personne réellement connectée.
$router->register('auth.apercu.comptes', static function (Request $request) use ($buildAuth, &$sessionCourante): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = $sessionCourante ?? authentifie($auth, $request);
    $reel = $session['reel'];
    if (!in_array($reel['role'], ['admin', 'dispatcher'], true)) {
        Response::error('FORBIDDEN', 'Action non autorisée pour votre rôle.', 403);
    }
    Response::success(['comptes' => $auth->comptesVisibles($reel + ['entreprise_id' => $session['entreprise_id']])]);
});

// Démarre l'aperçu (lecture seule) : l'application s'affiche comme pour ce compte.
$router->register('auth.apercu.start', static function (Request $request) use ($buildAuth, &$sessionCourante): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = $sessionCourante ?? authentifie($auth, $request);
    verifieCsrf($session, $request);
    $cibleId = is_string($request->json()['utilisateur_id'] ?? null) ? (string) $request->json()['utilisateur_id'] : '';
    try {
        $auth->demarrerApercu((string) $session['token'], (string) $session['reel']['id'], $cibleId);
    } catch (DomainException $error) {
        Response::error('APERCU_REFUSE', $error->getMessage(), 403);
    }
    $nouvelle = authentifie($auth, $request);
    Response::success([
        'utilisateur' => $nouvelle['utilisateur'],
        'entreprise' => $auth->avecForfait($nouvelle['entreprise'], (string) $nouvelle['utilisateur']['role']),
        'csrf' => $nouvelle['csrf'],
        'apercu' => $nouvelle['apercu'],
    ]);
});

// Termine l'aperçu : retour au compte de la personne connectée.
$router->register('auth.apercu.stop', static function (Request $request) use ($buildAuth, &$sessionCourante): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = $sessionCourante ?? authentifie($auth, $request);
    verifieCsrf($session, $request);
    $auth->arreterApercu((string) $session['token']);
    $nouvelle = authentifie($auth, $request);
    Response::success([
        'utilisateur' => $nouvelle['utilisateur'],
        'entreprise' => $auth->avecForfait($nouvelle['entreprise'], (string) $nouvelle['utilisateur']['role']),
        'csrf' => $nouvelle['csrf'],
        'apercu' => null,
    ]);
});

// Changement de mot de passe : action qui écrit → jeton CSRF exigé.
$router->register('auth.password', static function (Request $request) use ($buildAuth, &$sessionCourante): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = $sessionCourante ?? authentifie($auth, $request);
    verifieCsrf($session, $request);
    $payload = $request->json();
    $actuel = is_string($payload['current'] ?? null) ? (string) $payload['current'] : '';
    $nouveau = is_string($payload['password'] ?? null) ? (string) $payload['password'] : '';
    try {
        $auth->changerMotDePasse(
            (string) $session['utilisateur']['id'],
            $actuel,
            $nouveau,
            AuthService::hash((string) $session['token'])
        );
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_PASSWORD', $error->getMessage(), 400);
    } catch (DomainException $error) {
        Response::error('PASSWORD_REFUSED', $error->getMessage(), 403);
    }
    // Audit SEC-11 : rotation du jeton de la session courante après changement de mot de passe.
    $nouveauJeton = $auth->tournerJeton((string) $session['token'], (string) $session['reel']['id']);
    AuthService::poserCookie($nouveauJeton);
    Response::success(['changed' => true, 'csrf' => AuthService::csrf($nouveauJeton)]);
});

// Domicile personnel : lu et modifié uniquement par l'utilisateur réellement connecté (jamais journalisé).
$router->register('compte.domicile', static function (Request $request) use ($buildAuth, &$sessionCourante): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = $sessionCourante ?? authentifie($auth, $request);
    verifieCsrf($session, $request);
    if (($session['apercu'] ?? null) !== null) {
        Response::error('APERCU_LECTURE_SEULE', 'Modification impossible en mode « Voir en tant que ».', 403);
    }

    $payload = $request->json();
    $repo = new UtilisateursRepository(Database::get(Config::all()), (string) $session['entreprise_id']);
    $userId = (string) $session['reel']['id'];

    if (!empty($payload['supprimer'])) {
        $repo->supprimerDomicile($userId);
        Response::success(['domicile' => null]);
    }

    try {
        $label = Validator::text($payload['label'] ?? null, 'Adresse du domicile', 200);
        $lat = Validator::latitude($payload['lat'] ?? null, 'Latitude');
        $lng = Validator::longitude($payload['lng'] ?? null, 'Longitude');
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_HOME', $error->getMessage(), 400);
    }

    $repo->enregistrerDomicile($userId, $label, $lat, $lng);
    Response::success([
        'domicile' => [
            'label' => $label,
            'lat' => $lat,
            'lng' => $lng,
        ],
    ]);
});
