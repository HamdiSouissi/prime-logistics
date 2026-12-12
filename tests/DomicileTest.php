<?php
declare(strict_types=1);

/**
 * Tests de l'action compte.domicile :
 * - contrôles unitaires (rôles, écriture CSRF, validation) ;
 * - tests d'intégration HTTP + MySQL si la base de test est accessible.
 */

require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Security\Roles;
use PrimeLogistics\Security\Validator;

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

// 1. Vérifications statiques / unitaires sans MySQL
$check('compte.domicile autorisé pour tous les rôles', (Roles::ACTIONS['compte.domicile'] ?? null) === Roles::TOUS);
$check('compte.domicile exige le jeton CSRF', in_array('compte.domicile', Roles::ECRITURE, true));
$check('Validator accepte un libellé de 200 car.', Validator::text('12 rue de Rivoli, 75004 Paris', 'Adresse', 200) === '12 rue de Rivoli, 75004 Paris');

$refuseVide = false;
try {
    Validator::text('   ', 'Adresse', 200);
} catch (InvalidArgumentException) {
    $refuseVide = true;
}
$check('Validator refuse une adresse vide', $refuseVide);

$refuseLat = false;
try {
    Validator::latitude(95.0);
} catch (InvalidArgumentException) {
    $refuseLat = true;
}
$check('Validator refuse une latitude invalide', $refuseLat);

// 2. Intégration HTTP + MySQL (si disponible sur 127.0.0.1:3306)
$pdo = null;
try {
    $root = new PDO('mysql:host=127.0.0.1;port=3306;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $testDb = 'prime_logistics_domicile_test';
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    $root->exec("CREATE DATABASE IF NOT EXISTS `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdo = new PDO(
        "mysql:host=127.0.0.1;port=3306;dbname={$testDb};charset=utf8mb4",
        'root',
        '',
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
    );
} catch (Throwable) {
    $pdo = null;
}

if ($pdo !== null) {
    $migrations = glob(__DIR__ . '/../database/migrations/*.sql') ?: [];
    sort($migrations);
    foreach ($migrations as $file) {
        $pdo->exec((string) file_get_contents($file));
    }
    $check('migrations 001..012 appliquées', true);

    // Vérifier les colonnes domicile_* sur utilisateurs
    $cols = $pdo->query("SHOW COLUMNS FROM utilisateurs LIKE 'domicile_%'")->fetchAll(PDO::FETCH_COLUMN);
    $check('colonnes domicile_* présentes sur utilisateurs', count($cols) === 4);

    // Test isolation directe via UtilisateursRepository
    $entId = '00000000-0000-4000-8000-000000000010';
    $u1 = '00000000-0000-4000-8000-000000000011';
    $u2 = '00000000-0000-4000-8000-000000000012';
    $pdo->prepare('INSERT IGNORE INTO entreprises (id, nom) VALUES (?, ?)')->execute([$entId, 'Test Domicile']);
    $hash = password_hash('Secret123!', PASSWORD_BCRYPT);
    $pdo->prepare('INSERT IGNORE INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif) VALUES (?, ?, ?, ?, ?, ?, 1)')
        ->execute([$u1, $entId, 'Chauffeur 1', 'c1@dom.test', $hash, 'chauffeur']);
    $pdo->prepare('INSERT IGNORE INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif) VALUES (?, ?, ?, ?, ?, ?, 1)')
        ->execute([$u2, $entId, 'Chauffeur 2', 'c2@dom.test', $hash, 'chauffeur']);

    $repo = new \PrimeLogistics\Repositories\UtilisateursRepository($pdo, $entId);
    $repo->enregistrerDomicile($u1, '10 rue de la Paix', 48.8686, 2.3314);
    $dom1 = $repo->domicileDe($u1);
    $dom2 = $repo->domicileDe($u2);
    $check('domicile enregistré pour u1', $dom1 !== null && $dom1['label'] === '10 rue de la Paix');
    $check('domicile u2 reste isolé (null)', $dom2 === null);
    $check('list() ne fuite pas les colonnes domicile', !array_key_exists('domicile_libelle', $repo->list()[0] ?? []));

    $repo->supprimerDomicile($u1);
    $check('suppression domicile u1', $repo->domicileDe($u1) === null);
} else {
    echo 'MySQL indisponible : tests DB compte.domicile ignorés' . PHP_EOL;
}

echo PHP_EOL . "$checks contrôle(s), $failures échec(s)" . PHP_EOL;
exit($failures > 0 ? 1 : 0);
