<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\WebPushService;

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
