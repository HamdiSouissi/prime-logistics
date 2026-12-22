<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Forfaits\Limites;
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
use PrimeLogistics\Support\Logger;

/**
 * API — optimisation, prévision, itinéraires et tracés.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// Optimisation côté serveur : matrice OSRM + tournée ordonnée par le solveur.
$router->register('optimize', static function (Request $request) use ($buildRouting, &$sessionCourante): void {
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
        // V1.7 : arrêts par tournée ; un chauffeur en tournée n'est jamais bloqué.
        if ($sessionCourante !== null && !(
            ($sessionCourante['utilisateur']['role'] ?? '') === 'chauffeur'
            && (new ForfaitService(Database::get(Config::all())))->tourEnCours(
                (string) $sessionCourante['entreprise_id'],
                (string) $sessionCourante['utilisateur']['id']
            )
        )) {
            Limites::verifierArrets($sessionCourante['forfaitLigne'] ?? [], count($rawStops));
        }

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

    if ($sessionCourante !== null) {
        $placeIds = [];
        foreach ($rawStops as $rawStop) {
            if (is_array($rawStop) && is_string($rawStop['placeId'] ?? null) && trim($rawStop['placeId']) !== '') {
                $placeIds[] = trim($rawStop['placeId']);
            }
        }
        if ($placeIds !== []) {
            try {
                $pdo = Database::get(Config::all());
                $lieuxRepo = new \PrimeLogistics\Repositories\LieuxRepository($pdo, (string) $sessionCourante['entreprise_id']);
                if ($lieuxRepo->findArchivesParmi($placeIds) !== []) {
                    Response::error('PLACE_ARCHIVED', 'Un point archivé ne peut pas être optimisé.', 409);
                }
            } catch (\Throwable) {
                // Config sans base en mode V1.1 : ne pas bloquer l'optimisation.
            }
        }
    }

    $routing = $buildRouting();
    $service = new OptimizationService(
        $routing['osrm'],
        new TspSolver(
            (int) Config::get('optimizer.exact_max', 14),
            (int) Config::get('optimizer.two_opt_passes', 12),
            (int) Config::get('optimizer.multi_starts', 10),
            (int) Config::get('optimizer.time_budget_ms', 1500)
        ),
        $routing['prediction'],
        (int) Config::get('optimizer.min_gain_s', 300),
        (array) Config::get('optimizer', [])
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
        (new \PrimeLogistics\Support\Logger(__DIR__ . '/../../storage/logs'))->log('warning', 'optimize : arrêt inaccessible', [
            'stop_id' => $stops[$error->stopIndex()]['id'] ?? null,
            'message' => $error->getMessage(),
        ]);
        Response::error(
            'UNREACHABLE_ADDRESS',
            $error->getMessage(),
            422,
            [
                'stop_id' => $stops[$error->stopIndex()]['id'],
                'stop_label' => $error->stopLabel(),
            ]
        );
    } catch (\Throwable $error) {
        (new \PrimeLogistics\Support\Logger(__DIR__ . '/../../storage/logs'))->log('error', 'optimize : échec routage', [
            'type' => get_class($error),
            'message' => $error->getMessage(),
            'file' => basename($error->getFile()) . ':' . $error->getLine(),
            'stops' => count($stops),
        ]);
        Response::error(
            'ROUTING_UNAVAILABLE',
            $error->getMessage() !== '' ? $error->getMessage() : 'Le service de calcul d’itinéraire est momentanément indisponible.',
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
