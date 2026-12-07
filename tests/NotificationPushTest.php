<?php
declare(strict_types=1);

/**
 * Tests unitaires V1.3.x — NotificationService + planification Web Push sans MySQL.
 * Exécution : php tests/NotificationPushTest.php
 */
require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Services\NotificationService;
use PrimeLogistics\Services\WebPushService;

$checks = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$checks, &$failures): void {
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

        return;
    }
    echo 'OK ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
};

// Base SQLite en mémoire pour NotificationsRepository (aucune dépendance MySQL).
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec(
    'CREATE TABLE notifications (
        id TEXT PRIMARY KEY,
        entreprise_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        type TEXT NOT NULL,
        affectation_id TEXT NULL,
        date_tournee TEXT NOT NULL,
        message TEXT NOT NULL,
        lu_le TEXT NULL DEFAULT NULL,
        cree_le TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )'
);

$cfgFile = tempnam(sys_get_temp_dir(), 'pl-notif-cfg-');
file_put_contents($cfgFile, "<?php\nreturn " . var_export([
    'push' => [
        'enabled' => true,
        'vapid_public' => 'BTestPublicKey00000000000000000000000000000000000000000000000000000000000000000000000000',
        'vapid_private' => 'test-private-key',
        'subject' => 'mailto:test@prime.local',
    ],
], true) . ";\n");
Config::load($cfgFile);
@unlink($cfgFile);

$repo = new NotificationsRepository($pdo, 'ent-test-1');
$check('entrepriseId() public renvoie l’entreprise', $repo->entrepriseId() === 'ent-test-1');

// 1. push.enabled = true : notifier() ne lève aucune exception et planifie un envoi.
$planifies = 0;
WebPushService::setActeurCourant('disp-1');
WebPushService::setPlanificateur(static function (callable $fn) use (&$planifies): void {
    $planifies++;
});

$service = new NotificationService($repo);
$err1 = null;
$id1 = '';
try {
    $id1 = $service->notifier('chauf-1', 'planifiee', 'aff-123456', '2026-12-09', 'Tournée libre 09/12');
} catch (\Throwable $e) {
    $err1 = $e;
}

$check('notifier() sans exception avec push.enabled = true', $err1 === null && $id1 !== '');
$check('notifier() planifie 1 envoi push', $planifies === 1);
$nbRows1 = (int) $pdo->query('SELECT COUNT(*) FROM notifications')->fetchColumn();
$check('notification enregistrée en base (cas 1)', $nbRows1 === 1);

// 2. Erreur simulée dans le push : notifier() renvoie quand même l'id de notification.
WebPushService::setPlanificateur(static function (callable $fn): void {
    throw new \RuntimeException('Erreur simulée WebPush');
});

$err2 = null;
$id2 = '';
try {
    $id2 = $service->notifier('chauf-1', 'modifiee', 'aff-789', '2026-12-10', 'Tournée Nord');
} catch (\Throwable $e) {
    $err2 = $e;
}

WebPushService::setPlanificateur(null);
WebPushService::setActeurCourant(null);

$check('notifier() sans exception malgré erreur push simulée', $err2 === null && $id2 !== '');
$nbRows2 = (int) $pdo->query('SELECT COUNT(*) FROM notifications')->fetchColumn();
$check('notification enregistrée en base malgré échec push (cas 2)', $nbRows2 === 2);

echo sprintf("\nRésultat NotificationPushTest : %d/%d vérifications OK.\n", $checks - $failures, $checks);
exit($failures > 0 ? 1 : 0);
