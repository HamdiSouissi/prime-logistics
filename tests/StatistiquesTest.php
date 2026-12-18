<?php
declare(strict_types=1);

/**
 * Lot 6 (v1.5-perf) — Statistiques : droits (admin et dispatcher oui, chauffeur et préparateur 403),
 * isolation entre entreprises, filtres période / chauffeur, état vide, cache de 5 minutes invalidé
 * par une fin de tournée, résultats identiques avec ou sans cache.
 * Base dédiée prime_logistics_stats_test, serveur sur le port 8031 ; config/config.php n'est jamais modifié.
 * Exécution : php tests/StatistiquesTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Services\Statistiques\CacheStatistiques;

const APP_PORT = 8031;

$checks = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$checks, &$failures): void {
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

        return;
    }
    echo 'OK ' . $label . PHP_EOL;
};

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    echo "MySQL indisponible : suite ignorée (config/config.php absent)\n";
    exit(0);
}
$rootConfig = require $configPath;
try {
    $root = new PDO(
        sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $rootConfig['db']['host'] ?? '127.0.0.1', (int) ($rootConfig['db']['port'] ?? 3306)),
        (string) ($rootConfig['db']['user'] ?? 'root'),
        (string) ($rootConfig['db']['password'] ?? ''),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
} catch (Throwable $e) {
    echo 'MySQL indisponible : suite ignorée (' . $e->getMessage() . ")\n";
    exit(0);
}

$testDb = 'prime_logistics_stats_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$testConfig = str_replace(
    ['%HOST%', '%PORT%', '%USER%', '%PASSWORD%', '%DB%'],
    [
        (string) ($rootConfig['db']['host'] ?? '127.0.0.1'), (string) ($rootConfig['db']['port'] ?? 3306),
        (string) ($rootConfig['db']['user'] ?? 'root'), (string) ($rootConfig['db']['password'] ?? ''), $testDb,
    ],
    <<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:8031'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => ['auth' => ['login' => 100], 'default_read' => 1000, 'default_write' => 1000],
    'db' => ['host' => '%HOST%', 'port' => %PORT%, 'name' => '%DB%', 'user' => '%USER%', 'password' => '%PASSWORD%'],
];
PHP
);

$pdo = new PDO('mysql:dbname=' . $testDb . ';charset=utf8mb4', (string) ($rootConfig['db']['user'] ?? 'root'),
    (string) ($rootConfig['db']['password'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
foreach (glob(__DIR__ . '/../database/migrations/*.sql') ?: [] as $file) {
    $pdo->exec(file_get_contents($file));
}

$ENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
$U = [
    'admin' => ['aaaaaaaa-aaaa-4aaa-8aaa-111111111111', $ENT_A, 'admin', 'admin.a@test.fr'],
    'dispatcher' => ['aaaaaaaa-aaaa-4aaa-8aaa-222222222222', $ENT_A, 'dispatcher', 'disp.a@test.fr'],
    'chauffeur' => ['aaaaaaaa-aaaa-4aaa-8aaa-333333333333', $ENT_A, 'chauffeur', 'karim.a@test.fr'],
    'chauffeur2' => ['aaaaaaaa-aaaa-4aaa-8aaa-444444444444', $ENT_A, 'chauffeur', 'karim2.a@test.fr'],
    'preparateur' => ['aaaaaaaa-aaaa-4aaa-8aaa-555555555555', $ENT_A, 'preparateur', 'prep.a@test.fr'],
    'adminB' => ['bbbbbbbb-bbbb-4bbb-8bbb-111111111111', $ENT_B, 'admin', 'admin.b@test.fr'],
];
$MDP = 'MotDePasseTest1';
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Entreprise B']);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
foreach ($U as $nom => [$id, $ent, $role, $email]) {
    $insUser->execute([$id, $ent, $nom, $email, password_hash($MDP, PASSWORD_DEFAULT), $role]);
}
// Tournées terminées : 2 pour le chauffeur 1 (jours -1 et -2), 1 pour le chauffeur 2 (jour -3), 1 pour l'entreprise B.
$insT = $pdo->prepare(
    'INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_nom, date, depart_reel, fin_reelle, statut)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
);
$jour = static fn (int $moins): string => date('Y-m-d', strtotime("-{$moins} day"));
$insT->execute(['cccc0001-0000-4000-8000-000000000001', $ENT_A, $U['chauffeur'][0], 'Tournée 1', $jour(1), $jour(1) . ' 05:00:00', $jour(1) . ' 09:00:00', 'terminee']);
$insT->execute(['cccc0001-0000-4000-8000-000000000002', $ENT_A, $U['chauffeur'][0], 'Tournée 1', $jour(2), $jour(2) . ' 05:00:00', $jour(2) . ' 10:00:00', 'terminee']);
$insT->execute(['cccc0001-0000-4000-8000-000000000003', $ENT_A, $U['chauffeur2'][0], 'Tournée 2', $jour(3), $jour(3) . ' 05:00:00', $jour(3) . ' 08:00:00', 'terminee']);
$insT->execute(['cccc0002-0000-4000-8000-000000000001', $ENT_B, $U['adminB'][0], 'Tournée B', $jour(1), $jour(1) . ' 05:00:00', $jour(1) . ' 09:00:00', 'terminee']);

// Pas de reste d'un passage précédent dans le cache fichier (même entreprises de test, même jour).
CacheStatistiques::invalider($ENT_A);
CacheStatistiques::invalider($ENT_B);

$testConfigPath = testConfigFile('statistiques', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath, $ENT_A, $ENT_B): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
    CacheStatistiques::invalider($ENT_A);
    CacheStatistiques::invalider($ENT_B);
});
$ready = false;
try {
    $server = testServerStart(APP_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
    $ready = testServerWait($server);
} catch (RuntimeException $e) {
    echo $e->getMessage() . PHP_EOL;
}
$check('serveur de test démarré', $ready);
if (!$ready) {
    echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
    exit(1);
}

$entetes = static fn (): array => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT];
$appel = static function (string $action, array $corps, ?array $session) use ($entetes): array {
    $h = $entetes();
    if ($session !== null) {
        $h[] = 'Cookie: pl_session=' . $session['cookie'];
        $h[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $c = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
    $cookie = null;
    curl_setopt_array($c, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 15, CURLOPT_HTTPHEADER => $h,
        CURLOPT_POSTFIELDS => json_encode($corps, JSON_UNESCAPED_UNICODE),
        CURLOPT_HEADERFUNCTION => static function ($c, $l) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($l), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($l);
        },
    ]);
    $raw = curl_exec($c);
    $status = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE);
    curl_close($c);
    $body = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($body) ? $body : [], 'cookie' => $cookie];
};
$ouvrir = static function (string $cle) use ($appel, $U, $MDP): array {
    $r = $appel('auth.login', ['email' => $U[$cle][3], 'password' => $MDP], null);

    return ['cookie' => (string) $r['cookie'], 'csrf' => (string) ($r['body']['data']['csrf'] ?? '')];
};
$S = [];
foreach (array_keys($U) as $cle) {
    $S[$cle] = $ouvrir($cle);
    $check('connexion ' . $cle, $S[$cle]['cookie'] !== '' && $S[$cle]['csrf'] !== '');
}

// 1. Droits : encadrement oui, chauffeur et préparateur 403.
$sections = ['stats.apercu', 'stats.tournees', 'stats.chauffeurs', 'stats.magasins', 'stats.produits'];
foreach ($sections as $action) {
    foreach (['admin', 'dispatcher'] as $role) {
        $r = $appel($action, ['periode' => '30j'], $S[$role]);
        $check("$action autorisé pour $role", $r['status'] === 200 && isset($r['body']['data']['stats']), 'HTTP ' . $r['status']);
    }
    foreach (['chauffeur', 'preparateur'] as $role) {
        $r = $appel($action, ['periode' => '30j'], $S[$role]);
        $check("$action refusé (403) pour $role", $r['status'] === 403, 'HTTP ' . $r['status']);
    }
}

// 2. Chiffres : on repère le nombre de tournées dans l'aperçu (premier entier nommé « tournees »).
$trouver = static function (mixed $v, string $cle): mixed {
    $pile = [$v];
    while ($pile) {
        $x = array_pop($pile);
        if (is_array($x)) {
            foreach ($x as $k => $y) {
                if ($k === $cle && !is_array($y)) {
                    return $y;
                }
                $pile[] = $y;
            }
        }
    }

    return null;
};
$apercu = static fn (string $role, array $filtres = ['periode' => '30j']) => $appel('stats.apercu', $filtres, $S[$role])['body']['data']['stats'] ?? [];
$a30 = $apercu('admin');
$nbTournees = $trouver($a30, 'tournees');
$check('aperçu A : 3 tournées terminées', (int) $nbTournees === 3, var_export($nbTournees, true));
$check('aperçu B : isolation entre entreprises (1 tournée)', (int) $trouver($apercu('adminB'), 'tournees') === 1);
$check('admin et dispatcher voient les mêmes chiffres', json_encode($apercu('admin')) === json_encode($apercu('dispatcher')));

// 3. Filtres.
$parChauffeur = $apercu('admin', ['periode' => '30j', 'chauffeur_id' => $U['chauffeur'][0]]);
$check('filtre chauffeur : 2 tournées', (int) $trouver($parChauffeur, 'tournees') === 2);
$check('filtre période 7j : 3 tournées', (int) $trouver($apercu('admin', ['periode' => '7j']), 'tournees') === 3);
$check('chauffeur d\'une autre entreprise : état vide', (int) $trouver($apercu('admin', ['periode' => '30j', 'chauffeur_id' => $U['adminB'][0]]), 'tournees') === 0);

// 4. Cache : mêmes chiffres à la 2e lecture, et invalidation après un changement d'état.
$avant = json_encode($apercu('admin'));
$pdo->prepare("UPDATE tournees SET statut = 'terminee', date = ?, depart_reel = ?, fin_reelle = ? WHERE id = ?")->execute([$jour(1), $jour(1) . ' 05:00:00', $jour(1) . ' 09:30:00', 'cccc0001-0000-4000-8000-000000000001']);
$check('lecture en cache : chiffres inchangés', json_encode($apercu('admin')) === $avant);
$pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_nom, date, depart_reel, fin_reelle, statut) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    ->execute(['cccc0001-0000-4000-8000-000000000009', $ENT_A, $U['chauffeur'][0], 'Tournée 9', $jour(1), $jour(1) . ' 05:00:00', $jour(1) . ' 06:00:00', 'terminee']);
$check('nouvelle tournée invisible tant que le cache est valide', (int) $trouver($apercu('admin'), 'tournees') === 3);
CacheStatistiques::invalider($ENT_A);
$check('après invalidation (fin de tournée) : 4 tournées', (int) $trouver($apercu('admin'), 'tournees') === 4);
$check('invalidation de A sans effet sur B', (int) $trouver($apercu('adminB'), 'tournees') === 1);
$check('actions invalidantes reconnues (tours.sync n\'invalide plus à chaque lot)', CacheStatistiques::actionInvalidante('tours.reopen') && !CacheStatistiques::actionInvalidante('tours.sync') && !CacheStatistiques::actionInvalidante('stats.apercu'));
$check('événements invalidants : fin_sur_place, echec, annulation, fin_tournee', CacheStatistiques::evenementInvalidant('fin_sur_place')
    && CacheStatistiques::evenementInvalidant('echec') && CacheStatistiques::evenementInvalidant('annulation') && CacheStatistiques::evenementInvalidant('fin_tournee'));
$check('événements sans effet sur les chiffres : arrivee, position', !CacheStatistiques::evenementInvalidant('arrivee') && !CacheStatistiques::evenementInvalidant('position'));

// 5. Pas de recommandation avant 4 semaines d'historique.
$reco = $appel('stats.recommandations', ['periode' => '30j'], $S['admin']);
$check('recommandations : 200', $reco['status'] === 200, 'HTTP ' . $reco['status']);
$liste = $trouver($reco['body']['data'] ?? [], 'recommandations');
$check('aucune recommandation avant 4 semaines d\'historique', !is_array($liste) || $liste === []);

// 6. live.today : ETag, puis 304 sans corps quand rien n'a changé (lot 5).
$brut = static function (string $action, array $session, ?string $etag): array {
    $h = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT,
        'Cookie: pl_session=' . $session['cookie'], 'X-CSRF-Token: ' . $session['csrf']];
    if ($etag !== null) {
        $h[] = 'If-None-Match: ' . $etag;
    }
    $c = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
    $recu = null;
    curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => '{}', CURLOPT_TIMEOUT => 15, CURLOPT_HTTPHEADER => $h,
        CURLOPT_HEADERFUNCTION => static function ($c, $l) use (&$recu): int {
            if (stripos($l, 'etag:') === 0) {
                $recu = trim(substr($l, 5));
            }

            return strlen($l);
        }]);
    $corps = (string) curl_exec($c);
    $status = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE);
    curl_close($c);

    return ['status' => $status, 'etag' => $recu, 'corps' => $corps];
};
$l1 = $brut('live.today', $S['admin'], null);
$check('live.today : 200 avec ETag', $l1['status'] === 200 && $l1['etag'] !== null, 'HTTP ' . $l1['status']);
$l2 = $brut('live.today', $S['admin'], $l1['etag']);
$check('live.today : 304 sans corps si inchangé', $l2['status'] === 304 && $l2['corps'] === '', 'HTTP ' . $l2['status']);
$l3 = $brut('live.today', $S['admin'], '"autre"');
$check('live.today : ETag différent → 200 complet', $l3['status'] === 200 && $l3['corps'] !== '');

testServerStop($server);
echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
