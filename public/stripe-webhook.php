<?php
declare(strict_types=1);

/**
 * Événements Stripe. Hors OriginGuard, CSRF et session : seule la signature fait foi.
 * Chaque événement est gardé ; l'état appliqué est toujours relu chez Stripe.
 */

use PrimeLogistics\Services\Stripe\Webhook;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Config;

require __DIR__ . '/../src/bootstrap.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$repondre = static function (int $code, string $message): never {
    http_response_code($code);
    echo json_encode(['message' => $message], JSON_UNESCAPED_UNICODE);
    exit;
};

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    $repondre(405, 'Méthode refusée.');
}
$corps = (string) file_get_contents('php://input', false, null, 0, 1_048_577);
if (strlen($corps) > 1_048_576) {
    $repondre(413, 'Corps trop grand.');
}
if (!Database::available(Config::all())) {
    $repondre(500, 'Base indisponible.');
}
$pdo = Database::get(Config::all());
$service = AbonnementStripe::depuisConfig($pdo);
$secret = $service->stripe->secretWebhook();
if ($secret === '' || !Webhook::signatureValide($corps, (string) ($_SERVER['HTTP_STRIPE_SIGNATURE'] ?? ''), $secret, time())) {
    $repondre(400, 'Signature refusée.');
}
$evenement = json_decode($corps, true);
if (!is_array($evenement) || !is_string($evenement['id'] ?? null) || !is_string($evenement['type'] ?? null)) {
    $repondre(400, 'Événement illisible.');
}

try {
    $pdo->prepare('INSERT IGNORE INTO stripe_evenements (id, type) VALUES (?, ?)')
        ->execute([$evenement['id'], mb_substr($evenement['type'], 0, 80)]);
    $deja = $pdo->prepare('SELECT traite_le FROM stripe_evenements WHERE id = ?');
    $deja->execute([$evenement['id']]);
    if ($deja->fetchColumn() !== null) {
        $repondre(200, 'Déjà traité.');
    }
    (new Webhook($pdo, $service))->traiter(
        $evenement['type'],
        (array) ($evenement['data']['object'] ?? []),
        (array) ($evenement['data']['previous_attributes'] ?? [])
    );
    $pdo->prepare('UPDATE stripe_evenements SET traite_le = NOW(), erreur = NULL WHERE id = ?')->execute([$evenement['id']]);
} catch (\Throwable $erreur) {
    error_log('Webhook Stripe ' . $evenement['type'] . ' : ' . $erreur->getMessage());
    try {
        $pdo->prepare('UPDATE stripe_evenements SET erreur = ? WHERE id = ?')
            ->execute([mb_substr($erreur->getMessage(), 0, 500), $evenement['id']]);
    } catch (\Throwable) {
        // La base est en cause : Stripe renverra l'événement.
    }
    $repondre(500, 'Traitement à refaire.');
}
$repondre(200, 'Reçu.');
