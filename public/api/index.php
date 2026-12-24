<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Http\Router;
use PrimeLogistics\Security\LoginThrottle;
use PrimeLogistics\Security\OriginGuard;
use PrimeLogistics\Security\RateLimiter;
use PrimeLogistics\Security\Roles;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\AuthService;
use PrimeLogistics\Services\Forfaits\GardeForfait;
use PrimeLogistics\Services\Forfaits\LimiteDepassee;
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
use PrimeLogistics\Support\RequestTiming;

require __DIR__ . '/../../src/bootstrap.php';

RequestTiming::start();
Response::applySecurityHeaders();

$request = new Request();
$router = new Router($request);

/**
 * V1.2 M2 : session obligatoire pour toute action sauf `ping` et `auth.login`
 * quand la base est configurée ; jeton CSRF exigé pour toute action qui écrit.
 */
function authentifie(AuthService $auth, Request $request): array
{
    RequestTiming::startAuth();
    try {
        $session = $auth->resoudre($request->cookie(AuthService::COOKIE));
    } finally {
        RequestTiming::stopAuth();
    }
    if ($session === null) {
        Response::error('UNAUTHENTICATED', 'Connectez-vous pour continuer.', 401);
    }

    return $session;
}

function verifieCsrf(array $session, Request $request): void
{
    $header = $request->header('X-CSRF-Token');
    if (!is_string($header) || $header === '' || !hash_equals((string) $session['csrf'], $header)) {
        Response::error('CSRF_INVALID', 'Requête refusée : jeton de sécurité manquant ou invalide.', 403);
    }
}

/**
 * Créneau horaire d'un arrêt (V1.1) : « Avant 7h » = {start: null, end: "07:00"},
 * « 7h–10h » = {start: "07:00", end: "10:00"}. HH:MM ou null, sinon erreur contrôlée.
 */
function parseWindow(mixed $raw, int $number): ?array
{
    if ($raw === null) {
        return null;
    }
    if (!is_array($raw)) {
        throw new InvalidArgumentException('Créneau de l’arrêt ' . $number . ' invalide.');
    }
    $time = static function (mixed $value) use ($number, $raw): ?string {
        if ($value === null) {
            return null;
        }
        if (is_string($value) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value) === 1) {
            return $value;
        }
        throw new InvalidArgumentException('Créneau de l’arrêt ' . $number . ' invalide.');
    };
    $start = $time($raw['start'] ?? null);
    $end = $time($raw['end'] ?? null);
    if ($start === null && $end === null) {
        return null;
    }

    return ['start' => $start, 'end' => $end];
}

/** Quota mensuel TomTom : 0 ou absent = offre gratuite par défaut (18 000 requêtes), jamais « désactivé ». */
function trafficMonthlyQuota(): int
{
    $quota = (int) Config::get('traffic.monthly_quota', 18000);

    return $quota > 0 ? $quota : 18000;
}

/**
 * Services de trafic et de prévision. La clé TomTom reste dans la configuration
 * serveur : aucun de ces objets ne la renvoie dans une réponse API.
 */
$buildRouting = static function () use (&$sessionCourante): array {
    $traffic = (array) Config::get('traffic', []);
    // V1.7 : pas de trafic en direct pendant l'essai ; requêtes TomTom comptées par entreprise.
    if (($sessionCourante['forfaitLigne']['forfait'] ?? null) === 'essai') {
        $traffic['provider'] = 'none';
    }
    $entrepriseId = (string) ($sessionCourante['entreprise_id'] ?? '');
    $compter = $entrepriseId === '' ? null : static function (int $requetes) use ($entrepriseId): void {
        try {
            Database::get(Config::all())->prepare(
                'INSERT INTO trafic_compteurs (entreprise_id, mois, requetes) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE requetes = requetes + VALUES(requetes)'
            )->execute([$entrepriseId, date('Y-m'), $requetes]);
        } catch (Throwable) {
            // Compteur informatif : ne bloque jamais un calcul.
        }
    };
    $prediction = (array) Config::get('prediction', []);
    $throttle = new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle');
    $http = new HttpClient();
    $osrmCache = new FileCache(__DIR__ . '/../../storage/cache/osrm-matrix');
    $osrm = new OsrmClient($http, $throttle, (array) Config::get('osrm', []), $osrmCache);
    $quota = new TrafficQuota(
        __DIR__ . '/../../storage/cache/traffic',
        (string) Config::get('app.timezone', 'Europe/Paris'),
        $compter
    );
    $tomtom = new TomTomClient(
        $http,
        $throttle,
        $quota,
        $traffic,
        trafficMonthlyQuota()
    );
    $prediction['provider'] = (string) ($traffic['provider'] ?? 'none');
    $timer = new LegTimer(
        $tomtom,
        $osrm,
        new FileCache(__DIR__ . '/../../storage/cache/prediction'),
        $prediction
    );

    return ['osrm' => $osrm, 'quota' => $quota, 'tomtom' => $tomtom, 'prediction' => new PredictionService($timer)];
};

// Health-check sans secret : les vérifications d'en-têtes s'appliquent aux actions métier.
$router->register('ping', static function (Request $request): void {
    Response::success(['pong' => true]);
}, ['GET', 'HEAD', 'POST']);

// V1.2 M2 : construction du service d'authentification (null en mode sans compte).
$buildAuth = static function (): ?AuthService {
    if ((string) Config::get('db.name', '') === '') {
        return null; // Mode V1.1 sans compte : aucun écran de connexion, aucune session.
    }
    try {
        $pdo = Database::get(Config::all());
    } catch (Throwable $error) {
        // Audit SEC-01 : base configurée mais injoignable → refus (fail-closed),
        // jamais de bascule silencieuse en mode sans compte.
        (new Logger(__DIR__ . '/../../storage/logs'))->log('error', 'MySQL indisponible pour l’authentification', [
            'type' => get_class($error),
            'message' => $error->getMessage(),
        ]);
        Response::error('DATABASE_UNAVAILABLE', 'Service temporairement indisponible. Réessayez dans un instant.', 503);
    }

    return new AuthService(
        $pdo,
        new LoginThrottle($pdo),
        (string) ($_SERVER['HTTP_USER_AGENT'] ?? '')
    );
};

// V1.2 M3 / audit ARC-02 : routes regroupées par domaine sous src/Api/ (hors web).
require __DIR__ . '/../../src/Api/metier.php';
require __DIR__ . '/../../src/Api/routes-compte.php';
require __DIR__ . '/../../src/Api/routes-geo.php';
require __DIR__ . '/../../src/Api/routes-routage.php';
require __DIR__ . '/../../src/Api/routes-ia.php';
require __DIR__ . '/../../src/Api/routes-fichiers.php';
require __DIR__ . '/../../src/Api/routes-public.php';

$action = $request->query('action');
if (!is_string($action) || !$router->has($action)) {
    Response::error('UNKNOWN_ACTION', 'Action inconnue.', 400);
}
RequestTiming::setAction($action);
// Audit SEC-08 : méthode HTTP imposée (POST pour toute action sauf ping).
if (!$router->methodAllowed($action)) {
    header('Allow: ' . implode(', ', $router->allowedMethods($action)));
    Response::error('METHOD_NOT_ALLOWED', 'Méthode HTTP non autorisée.', 405);
}
// Audit SEC-04 : une route non déclarée dans Roles::ACTIONS n'est jamais servie.
if (!Roles::declaree($action)) {
    Response::error('FORBIDDEN', 'Action non autorisée.', 403);
}

$sessionCourante = null;

if ($action !== 'ping') {
    $originGuard = new OriginGuard(
        (array) Config::get('app.allowed_origins', []),
        (bool) Config::get('app.allow_test_tunnels', false)
    );
    $originPasses = match ($action) {
        'traffic.tile', 'medias.get', 'lettrevoiture.pdf', 'facture.pdf', 'bordereaux.pdf', 'demandes.modele' => $originGuard->passesImage($request),
        'medias.upload', 'produits.import.analyser' => $originGuard->passesMultipart($request),
        default => $originGuard->passes($request),
    };
    if (!$originPasses) {
        Response::error('FORBIDDEN', 'Requête refusée.', 403);
    }

    // V1.2 M2 : compte obligatoire dès que la base est configurée. Exceptions :
    // Roles::PUBLIQUES (`ping`, `auth.login`, `auth.logout`). Base injoignable :
    // $buildAuth répond 503 (audit SEC-01, plus aucun mode dégradé sans compte).
    if ((string) Config::get('db.name', '') !== '' && !Roles::publique($action)) {
        $auth = $buildAuth();
        if ($auth === null) {
            Response::error('DATABASE_UNAVAILABLE', 'Service temporairement indisponible.', 503);
        }
        $session = authentifie($auth, $request);
        $sessionCourante = $session;
        // V1.2 M2b : les 30 jours glissants côté navigateur aussi — cookie
        // re-datiné au maximum une fois par heure (la base est l'autorité).
        if (!empty($session['refreshCookie'])) {
            AuthService::poserCookie((string) $session['token']);
        }
        // V1.2 M2b : mot de passe temporaire bloquant — toute action sauf
        // auth.me, auth.password et auth.logout est refusée jusqu'au choix.
        if (!empty($session['utilisateur']['doitChangerMdp'])
            && $action !== 'auth.me' && $action !== 'auth.password' && $action !== 'auth.logout'
        ) {
            Response::error('PASSWORD_CHANGE_REQUIRED', 'Choisissez votre mot de passe pour continuer.', 403);
        }
        // V1.3.1 « Voir en tant que » : lecture seule, seul le retour est permis en écriture.
        if (!empty($session['apercu']) && Roles::ecrit($action) && $action !== 'auth.apercu.stop') {
            Response::error(
                'APERCU_LECTURE_SEULE',
                'Mode « Voir en tant que » : lecture seule. Touchez « Revenir » pour agir avec votre compte.',
                403
            );
        }
        // V1.2 M3 : droits côté serveur, table action → rôles.
        if (!Roles::permis($action, (string) $session['utilisateur']['role'])) {
            Response::error('FORBIDDEN', 'Action non autorisée pour votre rôle.', 403);
        }
        // V1.2 M2 : jeton CSRF exigé pour toute action qui écrit.
        if (Roles::ecrit($action)) {
            verifieCsrf($session, $request);
        }
        // V1.7 : forfait et désactivation (les envois d'une tournée commencée ne sont jamais refusés).
        $refus = GardeForfait::verifier(Database::get(Config::all()), $session, $action);
        if ($refus !== null) {
            Response::error($refus['code'], $refus['message'], 403, $refus['details']);
        }
    }

    $rateLimiter = new RateLimiter(__DIR__ . '/../../storage/cache/rate-limit');
    // Limites strictes uniquement pour ce qui coûte (IA, géocodage, routage, répartition)
    // ou peut être abusé (auth.login, scan). Les lectures internes montent à 240/min par
    // utilisateur et les écritures internes à 60/min par utilisateur.
    $strictLimits = [
        // Connexion : plafond de sécurité de 120/min par IP (un dépôt entier derrière la même box Wi-Fi) ;
        // la protection contre le brute force est par couple IP + e-mail (20/min, plus bas).
        'auth.login' => 120, 'auth.logout' => 30,
        'inscription.siren' => 20, 'inscription.adresse' => 40, 'inscription.envoyer' => 10,
        'inscription.renvoyer' => 5, 'inscription.valider' => 15, 'auth.mdp.demander' => 5, 'auth.mdp.changer' => 5,
        'geocode' => 30, 'reverse-geocode' => 20, 'autocomplete' => 30,
        'search_addresses' => 30, 'resolve_address' => 20, 'import.localiser' => 60,
        'scan_address' => 10, 'ai' => 10, 'parse-addresses' => 10, 'summary' => 10,
        'predict' => 10, 'optimize' => 10, 'route' => 20, 'route.legs' => 60,
        'tours.position' => 10, 'client.erreur' => 10, 'stats.recommandations' => 10,
        'repartition.disponibles' => 10, 'repartition.calculer' => 10,
        'repartition.evaluer' => 10, 'repartition.affecter' => 5,
    ];
    $defaultInternal = Roles::ecrit($action)
        ? (int) Config::get('rate_limit.default_write', 60)
        : (int) Config::get('rate_limit.default_read', 240);
    $fallbackLimit = $strictLimits[$action] ?? $defaultInternal;
    $configuredLimit = Config::get('rate_limit.' . $action);
    $limit = is_int($configuredLimit) || is_float($configuredLimit) || (is_string($configuredLimit) && is_numeric($configuredLimit))
        ? (int) $configuredLimit
        : $fallbackLimit;
    $rateKey = $sessionCourante !== null
        ? 'user:' . (string) ($sessionCourante['reel']['id'] ?? $sessionCourante['utilisateur']['id'])
        : 'ip:' . $request->ip();
    if (!$rateLimiter->allows($action, $rateKey, $limit)) {
        header('Retry-After: ' . $rateLimiter->lastRetryAfter());
        Response::error(
            'RATE_LIMITED',
            'Trop de requêtes. Veuillez patienter un instant avant de réessayer.',
            429
        );
    }
    // Connexion : 20 essais par minute et par couple IP + e-mail (réglable : rate_limit.auth.login_compte).
    if ($action === 'auth.login') {
        $emailEssai = $request->json()['email'] ?? '';
        $emailEssai = is_string($emailEssai) ? strtolower(trim($emailEssai)) : '';
        $limiteCompte = Config::get('rate_limit.auth.login_compte');
        $limiteCompte = is_int($limiteCompte) || (is_string($limiteCompte) && ctype_digit($limiteCompte)) ? (int) $limiteCompte : 20;
        if (!$rateLimiter->allows('auth.login.compte', 'ip:' . $request->ip() . '|' . $emailEssai, $limiteCompte)) {
            header('Retry-After: ' . $rateLimiter->lastRetryAfter());
            Response::error(
                'RATE_LIMITED',
                'Trop de requêtes. Veuillez patienter un instant avant de réessayer.',
                429
            );
        }
    }
}

// Perf : un succès d'une action qui change les chiffres efface le cache statistiques de l'entreprise.
if ($sessionCourante !== null && \PrimeLogistics\Services\Statistiques\CacheStatistiques::actionInvalidante($action)) {
    $entrepriseCache = (string) ($sessionCourante['entreprise_id'] ?? '');
    register_shutdown_function(static function () use ($entrepriseCache): void {
        $code = http_response_code();
        if ($entrepriseCache !== '' && ($code === false || $code < 400)) {
            \PrimeLogistics\Services\Statistiques\CacheStatistiques::invalider($entrepriseCache);
        }
    });
}

try {
    $router->dispatch();
} catch (LimiteDepassee $limite) {
    Response::error('FORFAIT_LIMITE', $limite->getMessage(), 403, [
        'limite' => $limite->limite,
        'maximum' => $limite->maximum,
        'actuel' => $limite->actuel,
    ]);
} catch (Throwable $error) {
    (new Logger(__DIR__ . '/../../storage/logs'))->log('error', 'Exception non gérée dans une action API', [
        'action' => $action,
        'type' => get_class($error),
        'message' => $error->getMessage(),
        'file' => $error->getFile(),
        'line' => $error->getLine(),
    ]);
    Response::error(
        'SERVER_ERROR',
        'Erreur serveur, la tournée n’a pas été enregistrée. Réessayez.',
        500
    );
}
