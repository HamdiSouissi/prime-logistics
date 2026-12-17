<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Services\StatistiquesService;

/**
 * API métier — statistiques du bureau (V1.4). Inclus par public/api/index.php (même portée que les autres).
 * `stats.bureau` : lecture seule, admin et dispatcher uniquement (Roles).
 */
$router->register('stats.bureau', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $periode = is_string($payload['periode'] ?? null) ? (string) $payload['periode'] : '4s';
    $vue = is_string($payload['vue'] ?? null) ? (string) $payload['vue'] : 'global';
    $filtre = is_array($payload['filtre'] ?? null) ? $payload['filtre'] : null;
    $service = new StatistiquesService($pdoDeSession($session));
    Response::success(['stats' => $service->calculer((string) $session['entreprise_id'], $periode, $vue, $filtre)]);
});
