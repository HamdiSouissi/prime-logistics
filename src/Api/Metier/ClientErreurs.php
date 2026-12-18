<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Support\Logger;

/**
 * API métier — remontée des erreurs JS du navigateur (journal serveur uniquement).
 * Inclus par src/Api/metier.php. Limite stricte : 10 par minute (public/api/index.php).
 */

$router->register('client.erreur', static function (Request $request) use ($sessionOuRefusee): void {
    $session = $sessionOuRefusee([]);
    $payload = $request->json();
    $texte = static fn (mixed $v, int $max): string => is_string($v) ? mb_substr(trim($v), 0, $max) : '';

    // Seules des données techniques : aucune autre donnée personnelle n'est enregistrée.
    (new Logger(__DIR__ . '/../../../storage/logs'))->log('client', $texte($payload['message'] ?? null, 300), [
        'utilisateur_id' => (string) ($session['utilisateur']['id'] ?? ''),
        'role' => (string) ($session['utilisateur']['role'] ?? ''),
        'entreprise_id' => (string) ($session['entreprise_id'] ?? ''),
        'source' => $texte($payload['source'] ?? null, 200),
        'ligne' => is_numeric($payload['ligne'] ?? null) ? (int) $payload['ligne'] : 0,
        'ecran' => $texte($payload['ecran'] ?? null, 40),
        'version' => $texte($payload['version'] ?? null, 20),
    ]);

    Response::success(['ok' => true]);
});
