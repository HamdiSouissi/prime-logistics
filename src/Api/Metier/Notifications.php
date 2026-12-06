<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\NotificationsRepository;

/**
 * API métier — notifications chauffeur (lecture et acquittement).
 * Inclus par src/Api/metier.php.
 */

$router->register('notifications.unread', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $pdo = $pdoDeSession($session);
    $repo = new NotificationsRepository($pdo, (string) $session['entreprise_id']);
    $userId = (string) $session['utilisateur']['id'];
    $rows = $repo->nonLues($userId);
    $count = count($rows) < 30 ? count($rows) : $repo->compterNonLues($userId);

    Response::success([
        'notifications' => array_map(static fn (array $r): array => [
            'id' => (string) $r['id'],
            'type' => (string) $r['type'],
            'affectation_id' => $r['affectation_id'] !== null ? (string) $r['affectation_id'] : null,
            'date_tournee' => (string) $r['date_tournee'],
            'message' => (string) $r['message'],
            'cree_le' => (string) $r['cree_le'],
        ], $rows),
        'count' => $count,
    ]);
});

$router->register('notifications.read', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $repo = new NotificationsRepository($pdo, (string) $session['entreprise_id']);
    $userId = (string) $session['utilisateur']['id'];

    if (!empty($payload['all'])) {
        $repo->marquerToutesLues($userId);
    } else {
        $id = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
        if ($id === '') {
            Response::error('INVALID_NOTIFICATION', 'Identifiant de notification manquant.', 400);
        }
        $repo->marquerLue($id, $userId);
    }

    Response::success([
        'read' => true,
        'count' => $repo->compterNonLues($userId),
    ]);
});
