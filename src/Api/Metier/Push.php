<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\WebPushService;
use PrimeLogistics\Support\Logger;

/**
 * API métier — notifications Web Push (clé publique VAPID, abonnement, désabonnement).
 */

$router->register('push.cle', static function (Request $request) use ($sessionOuRefusee): void {
    $sessionOuRefusee();
    $push = (array) Config::get('push', []);
    $public = trim((string) ($push['vapid_public'] ?? ''));
    $private = trim((string) ($push['vapid_private'] ?? ''));
    $enabled = !empty($push['enabled']) && $public !== '' && $private !== '';

    Response::success([
        'enabled' => $enabled,
        'publicKey' => $enabled ? $public : null,
    ]);
});

$router->register('push.abonner', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    if (($session['apercu'] ?? null) !== null) {
        Response::error('APERCU_LECTURE_SEULE', 'Abonnement impossible en mode « Voir en tant que ».', 403);
    }

    $payload = $request->json();
    $endpoint = is_string($payload['endpoint'] ?? null) ? trim((string) $payload['endpoint']) : '';
    $keys = is_array($payload['keys'] ?? null) ? $payload['keys'] : [];
    $p256dh = is_string($keys['p256dh'] ?? null) ? trim((string) $keys['p256dh']) : '';
    $auth = is_string($keys['auth'] ?? null) ? trim((string) $keys['auth']) : '';

    if (!WebPushService::endpointAutorise($endpoint)) {
        Response::error('INVALID_ENDPOINT', 'Service de notification non autorisé.', 400);
    }
    $rawPub = WebPushService::base64UrlDecode($p256dh);
    $rawAuth = WebPushService::base64UrlDecode($auth);
    if (strlen($rawPub) !== 65 || $rawPub[0] !== "\x04" || strlen($rawAuth) !== 16) {
        Response::error('INVALID_KEYS', 'Clés de chiffrement push invalides.', 400);
    }

    $appareil = '';
    if (is_string($payload['appareil'] ?? null) && trim((string) $payload['appareil']) !== '') {
        try {
            $appareil = Validator::text($payload['appareil'], 'Appareil', 80);
        } catch (InvalidArgumentException) {
            $appareil = mb_substr(trim((string) $payload['appareil']), 0, 80);
        }
    }
    $echecs = array_key_exists('echecs', $payload) ? (bool) $payload['echecs'] : true;

    $pdo = $pdoDeSession($session);
    $repo = new PushAbonnementsRepository($pdo, (string) $session['entreprise_id']);
    $id = $repo->enregistrer((string) $session['reel']['id'], $endpoint, $p256dh, $auth, $appareil, $echecs);

    Response::success(['subscribed' => true, 'id' => $id]);
});

$router->register('push.desabonner', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    if (($session['apercu'] ?? null) !== null) {
        Response::error('APERCU_LECTURE_SEULE', 'Désabonnement impossible en mode « Voir en tant que ».', 403);
    }
    $payload = $request->json();
    $endpoint = is_string($payload['endpoint'] ?? null) ? trim((string) $payload['endpoint']) : '';
    if ($endpoint === '') {
        Response::error('INVALID_ENDPOINT', 'Endpoint requis.', 400);
    }
    $pdo = $pdoDeSession($session);
    $repo = new PushAbonnementsRepository($pdo, (string) $session['entreprise_id']);
    $repo->supprimerParEndpoint($endpoint, (string) $session['reel']['id']);

    Response::success(['unsubscribed' => true]);
});

$router->register('push.diagnostic', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin']);
    $push = (array) Config::get('push', []);
    $pdo = $pdoDeSession($session);
    $repo = new PushAbonnementsRepository($pdo, (string) $session['entreprise_id']);

    $parUtilisateur = [];
    foreach ($repo->listerPourDiagnostic() as $row) {
        $uid = (string) $row['user_id'];
        if (!isset($parUtilisateur[$uid])) {
            $parUtilisateur[$uid] = [
                'user_id' => $uid,
                'nom' => (string) $row['user_nom'],
                'role' => (string) $row['user_role'],
                'nombre' => 0,
                'vu_le' => null,
                'appareils' => [],
            ];
        }
        $parUtilisateur[$uid]['nombre']++;
        $vuLe = $row['vu_le'] !== null ? (string) $row['vu_le'] : null;
        if ($vuLe !== null && ($parUtilisateur[$uid]['vu_le'] === null || $vuLe > $parUtilisateur[$uid]['vu_le'])) {
            $parUtilisateur[$uid]['vu_le'] = $vuLe;
        }
        $domaine = (string) (parse_url((string) $row['endpoint'], PHP_URL_HOST) ?: 'inconnu');
        $parUtilisateur[$uid]['appareils'][] = [
            'appareil' => (string) ($row['appareil'] ?? ''),
            'vu_le' => $vuLe,
            'erreurs' => (int) ($row['erreurs'] ?? 0),
            'domaine' => $domaine,
        ];
    }

    Response::success([
        'config' => WebPushService::diagnosticConfig($push),
        'openssl_ec' => WebPushService::opensslEcDisponible(),
        'curl' => function_exists('curl_multi_init') && function_exists('curl_init'),
        'fastcgi_finish_request' => function_exists('fastcgi_finish_request'),
        'abonnements' => array_values($parUtilisateur),
    ]);
});

$router->register('push.test', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    if (($session['apercu'] ?? null) !== null) {
        Response::error('APERCU_LECTURE_SEULE', 'Test impossible en mode « Voir en tant que ».', 403);
    }

    $pdo = $pdoDeSession($session);
    $repo = new PushAbonnementsRepository($pdo, (string) $session['entreprise_id']);
    $logger = new Logger(__DIR__ . '/../../../storage/logs');
    $service = new WebPushService($repo, (array) Config::get('push', []), null, $logger);

    $res = $service->envoyerTestUtilisateur((string) $session['reel']['id'], [
        'title' => 'Prime Logistics',
        'body' => 'Notification de test',
        'url' => '/',
        'tag' => 'prime-test',
    ]);

    if ((int) ($res['appareils'] ?? 0) === 0) {
        Response::success(['appareils' => 0]);
    }

    Response::success($res);
});
