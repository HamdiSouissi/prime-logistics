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

require __DIR__ . '/../../src/bootstrap.php';

Response::applySecurityHeaders();

$request = new Request();
$router = new Router($request);

/**
 * V1.2 M2 : session obligatoire pour toute action sauf `ping` et `auth.login`
 * quand la base est configurée ; jeton CSRF exigé pour toute action qui écrit.
 */
function authentifie(AuthService $auth, Request $request): array
{
    $session = $auth->resoudre($request->cookie(AuthService::COOKIE));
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
$buildRouting = static function (): array {
    $traffic = (array) Config::get('traffic', []);
    $prediction = (array) Config::get('prediction', []);
    $throttle = new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle');
    $http = new HttpClient();
    $osrm = new OsrmClient($http, $throttle, (array) Config::get('osrm', []));
    $quota = new TrafficQuota(
        __DIR__ . '/../../storage/cache/traffic',
        (string) Config::get('app.timezone', 'Europe/Paris')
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
});

// V1.2 M2 : construction du service d'authentification (null en mode sans compte).
$buildAuth = static function (): ?AuthService {
    if ((string) Config::get('db.name', '') === '') {
        return null; // Mode V1.1 sans compte : aucun écran de connexion, aucune session.
    }
    try {
        $pdo = Database::get(Config::all());
    } catch (RuntimeException) {
        return null; // MySQL injoignable : mode dégradé sans compte.
    }

    return new AuthService(
        $pdo,
        new LoginThrottle($pdo),
        (string) ($_SERVER['HTTP_USER_AGENT'] ?? '')
    );
};

// V1.2 M3 : API métier (lieux, planning, tournées, comptes, réglages).
require __DIR__ . '/business.php';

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
    try {
        $result = $auth->login($email, $password, $request->ip(), $resterConnecte);
    } catch (DomainException $error) {
        Response::error('LOGIN_REFUSED', $error->getMessage(), 401);
    }
    AuthService::poserCookie($result['token'], $resterConnecte);
    Response::success([
        'utilisateur' => $result['utilisateur'],
        'entreprise' => $result['entreprise'],
        'csrf' => $result['csrf'],
    ]);
});

// Déconnexion : suppression en base + invalidation du cookie.
$router->register('auth.logout', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    $session = $auth === null ? null : authentifie($auth, $request);
    if ($auth !== null && $session !== null) {
        $auth->deconnexion($session['token']);
    }
    AuthService::retirerCookie();
    Response::success(['loggedOut' => true]);
});

// Profil courant : utilisateur, rôle, entreprise, réglages, jeton CSRF.
$router->register('auth.me', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::success(['sansCompte' => true]); // Mode V1.1 : pas de session.
    }
    $session = authentifie($auth, $request);
    Response::success([
        'utilisateur' => $session['utilisateur'],
        'entreprise' => $session['entreprise'],
        'csrf' => $session['csrf'],
        'apercu' => $session['apercu'] ?? null,
    ]);
});

// V1.3.1 « Voir en tant que » : comptes visibles par la personne réellement connectée.
$router->register('auth.apercu.comptes', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = authentifie($auth, $request);
    $reel = $session['reel'];
    if (!in_array($reel['role'], ['admin', 'dispatcher'], true)) {
        Response::error('FORBIDDEN', 'Action non autorisée pour votre rôle.', 403);
    }
    Response::success(['comptes' => $auth->comptesVisibles($reel + ['entreprise_id' => $session['entreprise_id']])]);
});

// Démarre l'aperçu (lecture seule) : l'application s'affiche comme pour ce compte.
$router->register('auth.apercu.start', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = authentifie($auth, $request);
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
        'entreprise' => $nouvelle['entreprise'],
        'csrf' => $nouvelle['csrf'],
        'apercu' => $nouvelle['apercu'],
    ]);
});

// Termine l'aperçu : retour au compte de la personne connectée.
$router->register('auth.apercu.stop', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = authentifie($auth, $request);
    verifieCsrf($session, $request);
    $auth->arreterApercu((string) $session['token']);
    $nouvelle = authentifie($auth, $request);
    Response::success([
        'utilisateur' => $nouvelle['utilisateur'],
        'entreprise' => $nouvelle['entreprise'],
        'csrf' => $nouvelle['csrf'],
        'apercu' => null,
    ]);
});

// Changement de mot de passe : action qui écrit → jeton CSRF exigé.
$router->register('auth.password', static function (Request $request) use ($buildAuth): void {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = authentifie($auth, $request);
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
    Response::success(['changed' => true]);
});

// Géocodage réel : les contrôles d'origine et de quota s'appliquent avant ce gestionnaire.
$router->register('geocode', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez une adresse d’au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
    }

    $client = new NominatimClient(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/geocode'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        (array) Config::get('nominatim', [])
    );

    try {
        $result = $client->search($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'GEOCODE_UNAVAILABLE',
            'Le service de géocodage est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    if (count($result['results']) === 0) {
        Response::error(
            'ADDRESS_NOT_FOUND',
            'Adresse introuvable. Ajoutez le code postal ou la ville, puis réessayez.',
            404
        );
    }

    Response::success([
        'results' => $result['results'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Géocodage inverse : transforme la position du téléphone en adresse de dépôt.
$router->register('reverse-geocode', static function (Request $request): void {
    $payload = $request->json();

    try {
        $lat = Validator::latitude($payload['lat'] ?? null, 'Latitude');
        $lng = Validator::longitude($payload['lng'] ?? null, 'Longitude');
    } catch (InvalidArgumentException) {
        Response::error('INVALID_POSITION', 'La position transmise est invalide.', 400);
    }

    $client = new NominatimClient(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/geocode'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        (array) Config::get('nominatim', [])
    );

    try {
        $place = $client->reverse($lat, $lng);
    } catch (RuntimeException) {
        Response::error(
            'REVERSE_UNAVAILABLE',
            'Le service de géocodage est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    if ($place === null) {
        Response::error('ADDRESS_NOT_FOUND', 'Aucune adresse ne correspond à cette position.', 404);
    }

    Response::success($place);
});

// Autocomplétion pendant la frappe : Photon derrière le proxy, jamais Nominatim.
$router->register('autocomplete', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
    }

    $client = new PhotonClient(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/autocomplete'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        (array) Config::get('photon', [])
    );

    try {
        $result = $client->search($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'AUTOCOMPLETE_UNAVAILABLE',
            'Les suggestions sont momentanément indisponibles. La saisie libre reste possible.',
            503
        );
    }

    Response::success([
        'results' => $result['results'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Recherche fusionnée IGN + Photon : le carnet local est interrogé côté téléphone avant cet appel.
$router->register('search_addresses', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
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
        $result = $service->search($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'SEARCH_UNAVAILABLE',
            'Les suggestions sont momentanément indisponibles. La saisie libre reste possible.',
            503
        );
    }

    Response::success([
        'results' => $result['results'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Validation explicite (Entrée ou « Utiliser « … » ») : Photon d'abord, Nominatim seulement en secours.
$router->register('resolve_address', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
    }

    $resolver = new ExplicitAddressResolver(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/explicit'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        [
            'photon' => (array) Config::get('photon', []),
            'nominatim' => (array) Config::get('nominatim', []),
            'search' => (array) Config::get('search', []),
        ]
    );

    try {
        $result = $resolver->resolve($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'RESOLVE_UNAVAILABLE',
            'Adresse introuvable pour le moment. Vous pouvez poser le point sur la carte.',
            503
        );
    }

    Response::success([
        'results' => $result['results'],
        'source' => $result['source'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Lecture d'adresse sur une étiquette : photo traitée en mémoire, jamais stockée.
$router->register('scan_address', static function (Request $request): void {
    $payload = $request->json();
    $image = $payload['image'] ?? null;
    if (!is_string($image)
        || preg_match('#^data:image/(jpeg|png|webp|heic|heif);base64,([A-Za-z0-9+/=]+)$#s', $image, $match) !== 1
    ) {
        Response::error('INVALID_IMAGE', 'Choisissez une photo lisible au format JPEG, PNG ou WebP.', 400);
    }

    $bytes = base64_decode($match[2], true);
    if ($bytes === false || strlen($bytes) > AddressScanService::MAX_IMAGE_BYTES) {
        Response::error('IMAGE_TOO_LARGE', 'La photo est trop lourde. Reprenez-la avec moins de détails.', 413);
    }

    $vision = new GeminiClient(
        new HttpClient(),
        new AiRequestJournal(__DIR__ . '/../../storage/logs', Config::get('app.env') === 'dev'),
        array_merge(
            [
                'temperature' => Config::get('ai.temperature', 0.1),
                'max_tokens' => Config::get('ai.max_tokens', 800),
            ],
            (array) Config::get('ai.gemini', [])
        ),
        (int) Config::get('ai.timeout', 15)
    );
    $service = new AddressScanService($vision, new TextSanitizer());
    $result = $service->scan($bytes, 'image/' . $match[1]);

    Response::success($result);
});

// Optimisation côté serveur : matrice OSRM + tournée ordonnée par le solveur.
$router->register('optimize', static function (Request $request) use ($buildRouting): void {
    $payload = $request->json();

    try {
        $rawDepot = $payload['depot'] ?? null;
        if (!is_array($rawDepot)) {
            throw new InvalidArgumentException('Le dépôt est requis.');
        }
        $depot = [
            'label' => 'Dépôt',
            'lat' => Validator::latitude($rawDepot['lat'] ?? null, 'Latitude du dépôt'),
            'lng' => Validator::longitude($rawDepot['lng'] ?? null, 'Longitude du dépôt'),
        ];

        $rawStops = $payload['stops'] ?? null;
        if (!is_array($rawStops) || count($rawStops) < 1) {
            throw new InvalidArgumentException('Ajoutez au moins une adresse à livrer.');
        }
        $maxStops = max(1, (int) Config::get('optimizer.max_stops', 50));
        if (count($rawStops) > $maxStops) {
            throw new InvalidArgumentException('Le nombre d’arrêts est limité à ' . $maxStops . '.');
        }
        $rawStops = array_values($rawStops);

        $stops = [];
        $usedIds = [];
        $windows = [];
        $stopServiceMin = [];
        foreach ($rawStops as $index => $raw) {
            $number = $index + 1;
            if (!is_array($raw)) {
                throw new InvalidArgumentException('L’arrêt ' . $number . ' est invalide.');
            }
            $identifier = $raw['id'] ?? null;
            $baseId = is_string($identifier) && $identifier !== '' && mb_strlen($identifier) <= 64
                ? $identifier
                : 's' . $number;
            $id = $baseId;
            $suffix = 2;
            while (isset($usedIds[$id])) {
                $id = $baseId . '_' . $suffix++;
            }
            $usedIds[$id] = true;
            $stops[] = [
                'id' => $id,
                'label' => Validator::text($raw['label'] ?? null, 'Adresse ' . $number, 200),
                'lat' => Validator::latitude($raw['lat'] ?? null, 'Latitude de l’arrêt ' . $number),
                'lng' => Validator::longitude($raw['lng'] ?? null, 'Longitude de l’arrêt ' . $number),
            ];
            // V1.1 : durée d'arrêt par type (minutes) et créneau facultatif par arrêt.
            $serviceMin = $raw['service_min'] ?? null;
            if ($serviceMin !== null) {
                if (!is_numeric($serviceMin) || (int) $serviceMin < 0 || (int) $serviceMin > 720) {
                    throw new InvalidArgumentException('Durée d’arrêt de l’arrêt ' . $number . ' invalide.');
                }
                $stopServiceMin[$index] = (int) $serviceMin;
            }
            $windows[] = parseWindow($raw['window'] ?? null, $number);
        }
        $departAt = null;
        $rawDepart = $payload['depart_at'] ?? $payload['start_time'] ?? null;
        if (is_string($rawDepart) && trim($rawDepart) !== '') {
            try {
                $departAt = (new DateTimeImmutable($rawDepart))->format(DATE_ATOM);
            } catch (Exception) {
                throw new InvalidArgumentException('Heure de départ invalide.');
            }
        }
        $serviceS = [];
        foreach (is_array($payload['service_s'] ?? null) ? array_values($payload['service_s']) : [] as $value) {
            $serviceS[] = max(0, min(7200, (int) $value));
        }
        if ($serviceS === []) {
            $serviceS = array_fill(0, count($stops), (int) Config::get('prediction.service_s', 1200));
        }
        // V1.1 : service_min par arrêt (minutes) remplace service_s à la même position.
        foreach ($stopServiceMin as $index => $minutes) {
            $serviceS[$index] = $minutes * 60;
        }
        // V1.1 : retour au dépôt (défaut) ou fin au dernier arrêt choisi par l'optimiseur.
        $returnToDepot = ($payload['return_to_depot'] ?? true) !== false;
        // V1.1 : domicile transmis uniquement pour le trajet retour, jamais conservé.
        $home = null;
        if (isset($payload['home']) && is_array($payload['home'])) {
            $home = [
                'lat' => Validator::latitude($payload['home']['lat'] ?? null, 'Latitude du domicile'),
                'lng' => Validator::longitude($payload['home']['lng'] ?? null, 'Longitude du domicile'),
            ];
        }
        $factors = [];
        foreach (is_array($payload['leg_factors'] ?? null) ? $payload['leg_factors'] : [] as $key => $value) {
            if (is_string($key) && preg_match('/^(?:weekday|weekend)-\d{2}:00$/', $key) === 1 && is_numeric($value)) {
                $factors[$key] = (float) $value;
            }
        }
        // Ordre imposé par le livreur (« Réorganiser ») : permutation complète des identifiants d'arrêts.
        $fixedOrder = null;
        if (isset($payload['fixed_order'])) {
            $rawOrder = $payload['fixed_order'];
            if (!is_array($rawOrder) || count($rawOrder) !== count($stops)) {
                throw new InvalidArgumentException('L’ordre choisi ne correspond pas aux arrêts.');
            }
            $indexById = [];
            foreach ($stops as $index => $stop) {
                $indexById[$stop['id']] = $index;
            }
            $fixedOrder = [];
            foreach (array_values($rawOrder) as $stopId) {
                if (!is_string($stopId) || !isset($indexById[$stopId]) || in_array($indexById[$stopId], $fixedOrder, true)) {
                    throw new InvalidArgumentException('L’ordre choisi ne correspond pas aux arrêts.');
                }
                $fixedOrder[] = $indexById[$stopId];
            }
        }
    } catch (Exception $error) {
        Response::error('INVALID_TOUR', $error->getMessage(), 400);
    }

    $routing = $buildRouting();
    $service = new OptimizationService(
        $routing['osrm'],
        new TspSolver(
            (int) Config::get('optimizer.exact_max', 14),
            (int) Config::get('optimizer.two_opt_passes', 12),
            (int) Config::get('optimizer.multi_starts', 10)
        ),
        $routing['prediction']
    );

    $useLiveTraffic = $routing['quota']->shouldUseLive(
        trafficMonthlyQuota(),
        count($stops)
    );

    try {
        $result = $service->optimize(
            $depot,
            $stops,
            $departAt,
            $serviceS,
            $factors,
            $useLiveTraffic,
            $fixedOrder,
            $windows,
            $returnToDepot,
            $home
        );
    } catch (UnreachableStopException $error) {
        Response::error(
            'UNREACHABLE_ADDRESS',
            $error->getMessage(),
            422,
            [
                'stop_id' => $stops[$error->stopIndex()]['id'],
                'stop_label' => $error->stopLabel(),
            ]
        );
    } catch (RuntimeException) {
        Response::error(
            'ROUTING_UNAVAILABLE',
            'Le service de calcul d’itinéraire est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    Response::success($result);
});

// Prévision étape par étape : seules des coordonnées, des heures et des durées sont transmises.
$router->register('predict', static function (Request $request) use ($buildRouting): void {
    $payload = $request->json();

    try {
        $rawPoints = $payload['points'] ?? null;
        if (!is_array($rawPoints) || count($rawPoints) < 2 || count($rawPoints) > 60) {
            throw new InvalidArgumentException('La liste des points est invalide.');
        }
        $points = [];
        foreach (array_values($rawPoints) as $index => $raw) {
            if (!is_array($raw)) {
                throw new InvalidArgumentException('Point ' . ($index + 1) . ' invalide.');
            }
            $points[] = [
                'lat' => Validator::latitude($raw['lat'] ?? null, 'Latitude du point ' . ($index + 1)),
                'lng' => Validator::longitude($raw['lng'] ?? null, 'Longitude du point ' . ($index + 1)),
            ];
        }
        $departAt = Validator::text($payload['depart_at'] ?? null, 'Heure de départ', 40);
        try {
            $departAt = (new DateTimeImmutable($departAt))->format(DATE_ATOM);
        } catch (Exception) {
            throw new InvalidArgumentException('Heure de départ invalide.');
        }
        $serviceS = [];
        foreach (is_array($payload['service_s'] ?? null) ? array_values($payload['service_s']) : [] as $value) {
            $serviceS[] = max(0, min(7200, (int) $value));
        }
        $factors = [];
        foreach (is_array($payload['leg_factors'] ?? null) ? $payload['leg_factors'] : [] as $key => $value) {
            if (is_string($key) && preg_match('/^(?:weekday|weekend)-\d{2}:00$/', $key) === 1 && is_numeric($value)) {
                $factors[$key] = (float) $value;
            }
        }
        // V1.1 : créneau par arrêt (un par durée de service) et chemin ouvert.
        $windows = [];
        if (is_array($payload['windows'] ?? null)) {
            foreach (array_values($payload['windows']) as $index => $raw) {
                $windows[] = parseWindow($raw, $index + 1);
            }
            if (count($windows) !== count($serviceS)) {
                throw new InvalidArgumentException('Les créneaux ne correspondent pas aux arrêts.');
            }
        }
        $returnToDepot = ($payload['return_to_depot'] ?? true) !== false;
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_PREDICTION', $error->getMessage(), 400);
    }

    $routing = $buildRouting();
    try {
        $result = $routing['prediction']->predict($points, $departAt, $serviceS, $factors, true, $windows, !$returnToDepot);
    } catch (RuntimeException) {
        Response::error('PREDICTION_UNAVAILABLE', 'La prévision est momentanément indisponible.', 503);
    }

    // V1.1.1 C6 : même contrat de trafic que « optimize », « tomtom » ou « osrm ».
    $result['traffic'] = [
        'used' => ($result['source'] ?? null) === 'tomtom',
        'source' => ($result['source'] ?? null) === 'tomtom' ? 'tomtom' : 'osrm',
        'delayS' => (int) round((float) ($result['trafficDelayS'] ?? 0)),
        'reason' => $result['reason'] ?? null,
    ];

    Response::success($result);
});

// Itinéraire simple pour le retour domicile : coordonnées seules, jamais de libellé.
$router->register('route', static function (Request $request) use ($buildRouting): void {
    $payload = $request->json();

    try {
        $points = [];
        foreach (['from', 'to'] as $field) {
            $raw = $payload[$field] ?? null;
            if (!is_array($raw)) {
                throw new InvalidArgumentException('Les deux points sont requis.');
            }
            $points[] = [
                'lat' => Validator::latitude($raw['lat'] ?? null, 'Latitude ' . $field),
                'lng' => Validator::longitude($raw['lng'] ?? null, 'Longitude ' . $field),
            ];
        }
        $departAt = isset($payload['depart_at']) && is_string($payload['depart_at'])
            ? (new DateTimeImmutable($payload['depart_at']))->format(DATE_ATOM)
            : (new DateTimeImmutable('now'))->format(DATE_ATOM);
    } catch (Exception) {
        Response::error('INVALID_ROUTE', 'Les points de l’itinéraire sont invalides.', 400);
    }

    $routing = $buildRouting();
    $trafficUsed = false;
    $trafficReason = null;
    $delayS = 0;
    $durationS = null;
    $distanceM = null;
    $trafficGeometry = [];
    try {
        $traffic = $routing['tomtom']->route($points, $departAt);
        $trafficGeometry = is_array($traffic['geometry'] ?? null) ? $traffic['geometry'] : [];
        $trafficUsed = true;
        $durationS = $traffic['durationS'];
        $distanceM = $traffic['distanceM'];
        $delayS = (int) round($traffic['delayS']);
    } catch (TrafficUnavailableException $error) {
        // Motif technique renvoyé au front ; le libellé utilisateur reste inchangé.
        $trafficReason = $error->reason();
    }

    try {
        $osrmRoute = $routing['osrm']->route($points);
    } catch (RuntimeException) {
        if ($durationS === null) {
            Response::error('ROUTE_UNAVAILABLE', 'L’itinéraire est momentanément indisponible.', 503);
        }
        $osrmRoute = null;
    }

    if ($durationS === null) {
        $durationS = (float) $osrmRoute['duration'];
        $distanceM = (float) $osrmRoute['distance'];
    }
    // V1.1.2 D1 : tracé OSRM, sinon celui de TomTom ; la droite n'est qu'un dernier recours signalé.
    $approximate = false;
    if (is_array($osrmRoute) && count($osrmRoute['geometry']) >= 2) {
        $geometry = $osrmRoute['geometry'];
    } elseif (count($trafficGeometry) >= 2) {
        $geometry = $trafficGeometry;
    } else {
        $approximate = true;
        $geometry = [
            [$points[0]['lng'], $points[0]['lat']],
            [$points[1]['lng'], $points[1]['lat']],
        ];
    }
    $arrival = (new DateTimeImmutable($departAt))->add(new DateInterval('PT' . (int) round($durationS) . 'S'));

    Response::success([
        'distanceM' => (float) $distanceM,
        'durationS' => (float) $durationS,
        'etaAt' => $arrival->format(DATE_ATOM),
        'geometry' => $geometry,
        'approximate' => $approximate,
        'traffic' => ['used' => $trafficUsed, 'delayS' => $delayS, 'reason' => $trafficReason],
    ]);
});

// V1.3 Suivi en direct : tracé routier de chaque tronçon d'une tournée (OSRM uniquement,
// jamais TomTom : pas de quota consommé). Coordonnées seules ; cache fichier 7 jours.
$router->register('route.legs', static function (Request $request) use ($buildRouting): void {
    $payload = $request->json();
    $raw = $payload['points'] ?? null;
    if (!is_array($raw) || count($raw) < 2 || count($raw) > 40) {
        Response::error('INVALID_ROUTE', 'Les points de l’itinéraire sont invalides.', 400);
    }

    $points = [];
    try {
        foreach (array_values($raw) as $index => $point) {
            if (!is_array($point)) {
                throw new InvalidArgumentException('Point invalide.');
            }
            $points[] = [
                'lat' => Validator::latitude($point['lat'] ?? null, 'Latitude ' . $index),
                'lng' => Validator::longitude($point['lng'] ?? null, 'Longitude ' . $index),
            ];
        }
    } catch (Exception) {
        Response::error('INVALID_ROUTE', 'Les points de l’itinéraire sont invalides.', 400);
    }

    $cle = 'legs:' . implode(';', array_map(
        static fn (array $p): string => sprintf('%.5f,%.5f', $p['lat'], $p['lng']),
        $points
    ));
    $cache = new FileCache(__DIR__ . '/../../storage/cache/route-legs');
    $enCache = $cache->get($cle);
    if (is_array($enCache)) {
        Response::success(['legs' => $enCache]);
    }

    try {
        $route = $buildRouting()['osrm']->route($points);
    } catch (RuntimeException) {
        Response::error('ROUTE_UNAVAILABLE', 'L’itinéraire est momentanément indisponible.', 503);
    }

    $legs = [];
    foreach (is_array($route['legs'] ?? null) ? $route['legs'] : [] as $leg) {
        $geometrie = is_array($leg['geometry'] ?? null) ? $leg['geometry'] : [];
        $legs[] = ['geometry' => count($geometrie) >= 2 ? $geometrie : []];
    }
    if (count($legs) !== count($points) - 1) {
        Response::error('ROUTE_UNAVAILABLE', 'L’itinéraire est momentanément indisponible.', 503);
    }

    $cache->set($cle, $legs, 7 * 24 * 3600);
    Response::success(['legs' => $legs]);
});

// Analyse de liste : le texte est nettoyé localement avant tout appel externe.
$router->register('parse-addresses', static function (Request $request): void {
    $payload = $request->json();

    try {
        $text = Validator::text($payload['text'] ?? null, 'Texte à analyser', 4000, 1);
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_TEXT', $error->getMessage(), 400);
    }

    $result = AiServiceFactory::create(__DIR__ . '/../../storage/logs')->parse($text);
    Response::success($result);
});

// V1.1 L6 : lecture d'un fichier de tournées (CSV ou XLSX), lignes normalisées ;
// la localisation (carnet puis IGN/Photon) reste côté téléphone, ligne par ligne.
$router->register('import', static function (Request $request): void {
    $payload = $request->json();
    $filename = is_string($payload['filename'] ?? null) ? basename($payload['filename']) : 'fichier.csv';
    $data = $payload['data'] ?? null;
    if (!is_string($data) || $data === '') {
        Response::error('INVALID_FILE', 'Choisissez un fichier Excel ou CSV.', 400);
    }
    $bytes = base64_decode($data, true);
    if ($bytes === false) {
        Response::error('INVALID_FILE', 'Fichier illisible.', 400);
    }
    if (strlen($bytes) > ScheduleFileService::MAX_BYTES) {
        Response::error('FILE_TOO_LARGE', 'Le fichier dépasse 2 Mo.', 413);
    }
    $service = new ScheduleFileService();
    try {
        $parsed = $service->parse($filename, $bytes);
    } catch (RuntimeException $error) {
        Response::error('EXCEL_UNAVAILABLE', $error->getMessage(), 422);
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_IMPORT', $error->getMessage(), 400);
    }
    Response::success([
        'filename' => $filename,
        'count' => $parsed['count'],
        'rows' => $parsed['rows'],
    ]);
});

// V1.1 L6 : modèle téléchargeable (CSV toujours ; XLSX si ZipArchive est actif).
$router->register('model', static function (Request $request): void {
    $format = $request->query('format') === 'xlsx' ? 'xlsx' : 'csv';
    $service = new ScheduleFileService();
    if ($format === 'xlsx') {
        try {
            $bytes = $service->buildXlsx(ScheduleFileService::modelRows());
        } catch (RuntimeException $error) {
            Response::error('EXCEL_UNAVAILABLE', $error->getMessage(), 422);
        }
        selfSendFile($bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'modele-tournees.xlsx');
    }
    selfSendFile($service->buildCsv(ScheduleFileService::modelRows()), 'text/csv; charset=UTF-8', 'modele-tournees.csv');
});

// V1.1 L6 : export CSV/XLSX — les données viennent du téléphone, le serveur met en forme.
$router->register('export', static function (Request $request): void {
    $payload = $request->json();
    $format = ($payload['format'] ?? 'csv') === 'xlsx' ? 'xlsx' : 'csv';
    $table = $payload['table'] ?? null;
    if (!is_array($table) || count($table) < 1) {
        Response::error('INVALID_EXPORT', 'Rien à exporter.', 400);
    }
    if (count($table) > ScheduleFileService::MAX_ROWS + 1) {
        Response::error('INVALID_EXPORT', 'Trop de lignes à exporter.', 400);
    }
    $service = new ScheduleFileService();
    if ($format === 'xlsx') {
        try {
            $bytes = $service->buildXlsx($table);
        } catch (RuntimeException $error) {
            Response::error('EXCEL_UNAVAILABLE', $error->getMessage(), 422);
        }
        selfSendFile($bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (string) ($payload['filename'] ?? 'export.xlsx'));
    }
    selfSendFile($service->buildCsv($table), 'text/csv; charset=UTF-8', (string) ($payload['filename'] ?? 'export.csv'));
});

/** Envoie un fichier en téléchargement et arrête la requête (réponse non JSON). */
function selfSendFile(string $bytes, string $contentType, string $filename): void
{
    header('Content-Type: ' . $contentType);
    header('Content-Length: ' . strlen($bytes));
    header('Content-Disposition: attachment; filename="' . preg_replace('/[^A-Za-z0-9._-]/', '-', $filename) . '"');
    echo $bytes;
    exit;
}

// Résumé non bloquant : seuls les libellés et les totaux sont transmis à l'IA.
$router->register('summary', static function (Request $request): void {
    $payload = $request->json();

    try {
        $rawLabels = $payload['labels'] ?? null;
        if (!is_array($rawLabels) || count($rawLabels) < 1 || count($rawLabels) > 25) {
            throw new InvalidArgumentException('La liste d’adresses est invalide.');
        }
        $labels = [];
        foreach (array_values($rawLabels) as $label) {
            $labels[] = Validator::text($label, 'Libellé d’adresse', 200, 1);
        }
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_SUMMARY', $error->getMessage(), 400);
    }

    $distance = is_numeric($payload['distance_m'] ?? null) ? max(0.0, (float) $payload['distance_m']) : 0.0;
    $duration = is_numeric($payload['duration_s'] ?? null) ? max(0.0, (float) $payload['duration_s']) : 0.0;

    $result = AiServiceFactory::create(__DIR__ . '/../../storage/logs')
        ->summary($labels, $distance, $duration);

    if ($result === null) {
        Response::error('SUMMARY_UNAVAILABLE', 'Le résumé est momentanément indisponible.', 503);
    }
    Response::success($result);
});

$action = $request->query('action');
if (!is_string($action) || !$router->has($action)) {
    Response::error('UNKNOWN_ACTION', 'Action inconnue.', 400);
}

if ($action !== 'ping') {
    $originGuard = new OriginGuard(
        (array) Config::get('app.allowed_origins', []),
        (bool) Config::get('app.allow_test_tunnels', false)
    );
    if (!$originGuard->passes($request)) {
        Response::error('FORBIDDEN', 'Requête refusée.', 403);
    }

    // V1.2 M2 : compte obligatoire dès que la base est configurée. Exceptions :
    // `auth.login` (obtient la session) et `auth.logout` (la supprime).
    if ((string) Config::get('db.name', '') !== '' && $action !== 'auth.login' && $action !== 'auth.logout') {
        $auth = $buildAuth();
        if ($auth !== null) {
            $session = authentifie($auth, $request);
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
        }
    }

    $rateLimiter = new RateLimiter(__DIR__ . '/../../storage/cache/rate-limit');
    // Valeurs par défaut alignées sur config.example.php, même si la configuration locale est ancienne.
    $defaultLimits = [
        'autocomplete' => 30, 'search_addresses' => 30, 'resolve_address' => 20,
        'scan_address' => 10, 'predict' => 10, 'route' => 20, 'auth.login' => 20, 'auth.me' => 60,
        'tours.position' => 10, 'live.today' => 30, 'tourtypes.stats' => 60, 'route.legs' => 60,
        'repartition.disponibles' => 10, 'repartition.calculer' => 10, 'repartition.evaluer' => 10, 'repartition.affecter' => 5,
    ];
    $limit = (int) Config::get('rate_limit.' . $action, $defaultLimits[$action] ?? 10);
    if (!$rateLimiter->allows($action, $request->ip(), $limit)) {
        Response::error(
            'RATE_LIMITED',
            'Trop de requêtes. Veuillez patienter une minute avant de réessayer.',
            429
        );
    }
}

$router->dispatch();
