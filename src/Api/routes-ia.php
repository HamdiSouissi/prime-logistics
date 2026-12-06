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
use PrimeLogistics\Support\Logger;

/**
 * API — analyse de liste et résumé par IA.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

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
