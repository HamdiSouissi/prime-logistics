<?php
declare(strict_types=1);

/**
 * Tests serveur V1.3.x — Conflits d'horaires (Lot B) et « Problèmes à régler » (Lot C).
 * Exécution : php tests/ConflitsTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const APP_PORT = 8033;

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

$testDb = 'prime_logistics_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

$testConfig = <<<'PHP'
<?php
return [
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:8033'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => [
        'default_read' => 240,
        'default_write' => 240,
    ],
    'db' => [
        'host' => '%HOST%',
        'port' => %PORT%,
        'name' => 'prime_logistics_test',
        'user' => '%USER%',
        'password' => '%PASSWORD%',
    ],
];
PHP;
$testConfig = str_replace(
    ['%HOST%', '%PORT%', '%USER%', '%PASSWORD%'],
    [
        (string) ($rootConfig['db']['host'] ?? '127.0.0.1'),
        (string) ($rootConfig['db']['port'] ?? 3306),
        (string) ($rootConfig['db']['user'] ?? 'root'),
        (string) ($rootConfig['db']['password'] ?? ''),
    ],
    $testConfig
);

$pdo = new PDO(
    'mysql:dbname=' . $testDb . ';charset=utf8mb4',
    (string) ($rootConfig['db']['user'] ?? 'root'),
    (string) ($rootConfig['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
$migrations = glob(__DIR__ . '/../database/migrations/*.sql') ?: [];
sort($migrations);
foreach ($migrations as $file) {
    $pdo->exec((string) file_get_contents($file));
}

$ENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
$CH_KARIM = 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222';
$CH_SARA = 'aaaaaaaa-aaaa-4aaa-8aaa-333333333333';
$CH_INACTIF = 'aaaaaaaa-aaaa-4aaa-8aaa-444444444444';

$L1 = 'dddd1111-1111-4111-8111-111111111111';
$L_ARCH = 'dddd1111-1111-4111-8111-222222222222';

$T1 = 'ffff1111-1111-4111-8111-111111111111'; // 4h10 (08:30 -> ~12:40)
$T2 = 'ffff1111-1111-4111-8111-222222222222'; // 2h00
$T_MATIN = 'ffff1111-1111-4111-8111-333333333333'; // 5h30 (05:30 -> ~11:00)
$T_SANS_PT = 'ffff1111-1111-4111-8111-444444444444'; // 0 point actif

$pdo->prepare('INSERT INTO entreprises (id, nom, depot_lat, depot_lng) VALUES (?, ?, 45.73, 4.83)')->execute([$ENT, 'Test Ent']);
$insU = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, ?, 0)');
$insU->execute([$ADMIN, $ENT, 'Admin Test', 'admin@conflits.fr', password_hash('MotDePasseAdmin1', PASSWORD_DEFAULT), 'admin', 1]);
$insU->execute([$CH_KARIM, $ENT, 'Karim Benali', 'karim@conflits.fr', password_hash('MotDePasseKarim1', PASSWORD_DEFAULT), 'chauffeur', 1]);
$insU->execute([$CH_SARA, $ENT, 'Sara Martin', 'sara@conflits.fr', password_hash('MotDePasseSara1', PASSWORD_DEFAULT), 'chauffeur', 1]);
$insU->execute([$CH_INACTIF, $ENT, 'Paul Inactif', 'paul@conflits.fr', password_hash('MotDePassePaul1', PASSWORD_DEFAULT), 'chauffeur', 0]);

$insL = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, archive) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insL->execute([$L1, $ENT, 'Magasin Central', '10 Rue Garibaldi, Lyon', 45.75, 4.85, 'magasin', 0]);
$insL->execute([$L_ARCH, $ENT, 'Point Archivé', '99 Rue Fermée, Lyon', 45.76, 4.86, 'magasin', 1]);

$insT = $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)');
$insT->execute([$T1, $ENT, 'T1']);
$insT->execute([$T2, $ENT, 'T2']);
$insT->execute([$T_MATIN, $ENT, 'T-Matin']);
$insT->execute([$T_SANS_PT, $ENT, 'T4-Vide']);

$insLink = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, 0, 0)');
$insLink->execute([$T1, $L1]);
$insLink->execute([$T2, $L1]);
$insLink->execute([$T_MATIN, $L1]);
$insLink->execute([$T_SANS_PT, $L_ARCH]); // uniquement un point archivé => 0 point actif

// Historique de durée réelle pour fixer exactement les estimations :
$hier = date('Y-m-d', strtotime('-1 day'));
$insHist = $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insHist->execute(['11111111-1111-4111-8111-111111111111', $ENT, $CH_KARIM, $T1, 'T1', $hier, "$hier 08:30:00", "$hier 12:40:00"]); // 4h10
$insHist->execute(['11111111-1111-4111-8111-222222222222', $ENT, $CH_KARIM, $T2, 'T2', $hier, "$hier 09:00:00", "$hier 11:00:00"]); // 2h00
$insHist->execute(['11111111-1111-4111-8111-333333333333', $ENT, $CH_SARA, $T_MATIN, 'T-Matin', $hier, "$hier 05:30:00", "$hier 11:00:00"]); // 5h30

$d1 = date('Y-m-d', strtotime('+2 days'));
$d2 = date('Y-m-d', strtotime('+3 days'));
$d3 = date('Y-m-d', strtotime('+4 days'));
$d4 = date('Y-m-d', strtotime('+5 days'));

$AFF_T1 = 'eeee1111-1111-4111-8111-111111111111';
$AFF_MATIN = 'eeee1111-1111-4111-8111-222222222222';
$AFF_TERM = 'eeee1111-1111-4111-8111-333333333333';
$AFF_INACTIF = 'eeee1111-1111-4111-8111-444444444444';
$AFF_SANS_PT = 'eeee1111-1111-4111-8111-555555555555';

$insAff = $pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insAff->execute([$AFF_T1, $ENT, $d1, $T1, $CH_KARIM, '08:30:00', 'prevue']);
$insAff->execute([$AFF_MATIN, $ENT, $d2, $T_MATIN, $CH_SARA, '05:30:00', 'prevue']);
$insAff->execute([$AFF_TERM, $ENT, $d3, $T1, $CH_KARIM, '08:30:00', 'terminee']);
$insAff->execute([$AFF_INACTIF, $ENT, $d4, $T2, $CH_INACTIF, '07:00:00', 'prevue']);
$insAff->execute([$AFF_SANS_PT, $ENT, $d4, $T_SANS_PT, $CH_SARA, '08:00:00', 'prevue']);

$testConfigPath = testConfigFile('conflits', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
});

try {
    $server = testServerStart(APP_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
    $ready = false;
    for ($i = 0; $i < 40; $i++) {
        $probe = @fsockopen('127.0.0.1', APP_PORT);
        if ($probe !== false) {
            fclose($probe);
            $ready = true;
            break;
        }
        usleep(100_000);
    }
    if (!$ready) {
        echo "Serveur de test injoignable\n";
        exit(1);
    }

    $post = static function (string $action, array $payload, ?array $session = null): array {
        $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT];
        if ($session !== null) {
            $headers[] = 'Cookie: pl_session=' . $session['cookie'];
            $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
        }
        $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
            CURLOPT_HTTPHEADER => $headers,
        ]);
        $raw = (string) curl_exec($handle);
        $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        curl_close($handle);
        return ['status' => $status, 'body' => json_decode($raw, true) ?? []];
    };

    $login = static function (string $email, string $password): array {
        $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=auth.login');
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT],
        ]);
        $raw = (string) curl_exec($handle);
        $headerSize = (int) curl_getinfo($handle, CURLINFO_HEADER_SIZE);
        curl_close($handle);
        preg_match('/^Set-Cookie:\s*pl_session=([^;\r\n]+)/im', substr($raw, 0, $headerSize), $m);
        $body = json_decode(substr($raw, $headerSize), true) ?? [];
        return ['cookie' => $m[1] ?? '', 'csrf' => (string) ($body['data']['csrf'] ?? '')];
    };

    $admin = $login('admin@conflits.fr', 'MotDePasseAdmin1');

    // === LOT B ===
    // 1. 08:30-12:40 et 09:00 -> chevauchement
    $r = $post('planning.verifier', [
        'date' => $d1,
        'chauffeur_id' => $CH_KARIM,
        'depart_prevu' => '09:00',
        'tourtype_id' => $T2,
    ], $admin);
    $d = $r['body']['data'] ?? [];
    $check('08:30–12:40 et 09:00 → chevauchement',
        $r['status'] === 200
        && ($d['niveau'] ?? '') === 'chevauchement'
        && ($d['autres'][0]['debut'] ?? '') === '08:30'
        && ($d['autres'][0]['fin'] ?? '') === '~12:40'
        && ($d['autres'][0]['chevauche'] ?? false) === true,
        json_encode($d)
    );

    // 2. 05:30-11:00 et 14:00 -> meme_jour
    $r = $post('planning.verifier', [
        'date' => $d2,
        'chauffeur_id' => $CH_SARA,
        'depart_prevu' => '14:00',
        'tourtype_id' => $T2,
    ], $admin);
    $d = $r['body']['data'] ?? [];
    $check('05:30–11:00 et 14:00 → meme_jour',
        $r['status'] === 200
        && ($d['niveau'] ?? '') === 'meme_jour'
        && ($d['autres'][0]['chevauche'] ?? true) === false,
        json_encode($d)
    );

    // 3. Tournée terminée ignorée
    $r = $post('planning.verifier', [
        'date' => $d3,
        'chauffeur_id' => $CH_KARIM,
        'depart_prevu' => '09:00',
        'tourtype_id' => $T2,
    ], $admin);
    $check('tournée terminée ignorée → aucun', ($r['body']['data']['niveau'] ?? '') === 'aucun');

    // 4. affectation_id exclu lors de sa propre vérification
    $r = $post('planning.verifier', [
        'date' => $d1,
        'chauffeur_id' => $CH_KARIM,
        'depart_prevu' => '08:45',
        'tourtype_id' => $T1,
        'affectation_id' => $AFF_T1,
    ], $admin);
    $check('affectation_id exclu → aucun', ($r['body']['data']['niveau'] ?? '') === 'aucun');

    // 5. planning.assign 409 sans confirmer_conflit, 200 avec confirmer_conflit
    $r409 = $post('planning.assign', [
        'date' => $d1,
        'tourtype_id' => $T2,
        'chauffeur_id' => $CH_KARIM,
        'depart_prevu' => '09:00',
    ], $admin);
    $check('planning.assign sans confirmer_conflit → 409 CONFLIT_HORAIRE',
        $r409['status'] === 409 && ($r409['body']['error']['code'] ?? '') === 'CONFLIT_HORAIRE',
        json_encode($r409)
    );

    $r200 = $post('planning.assign', [
        'date' => $d1,
        'tourtype_id' => $T2,
        'chauffeur_id' => $CH_KARIM,
        'depart_prevu' => '09:00',
        'confirmer_conflit' => true,
    ], $admin);
    $AFF_T2_CHEVAUCHE = (string) ($r200['body']['data']['id'] ?? '');
    $check('planning.assign avec confirmer_conflit → 200', $r200['status'] === 200 && $AFF_T2_CHEVAUCHE !== '');

    // Affectation même jour sans chevauchement pour Sara (ne doit pas apparaître dans les problèmes)
    $rSara2 = $post('planning.assign', [
        'date' => $d2,
        'tourtype_id' => $T2,
        'chauffeur_id' => $CH_SARA,
        'depart_prevu' => '14:00',
    ], $admin);
    $check('planning.assign meme_jour sans confirmer_conflit → 200', $rSara2['status'] === 200);

    // === LOT C ===
    $rProb = $post('planning.problemes', [], $admin);
    $probs = $rProb['body']['data']['problemes'] ?? [];
    $types = array_column($probs, 'type');
    $check('planning.problemes détecte chevauchement, chauffeur_inactif, sans_point (pas meme_jour)',
        $rProb['status'] === 200
        && count($probs) === 3
        && in_array('chevauchement', $types, true)
        && in_array('chauffeur_inactif', $types, true)
        && in_array('sans_point', $types, true),
        json_encode($probs)
    );

    // Garder ainsi -> retire le chevauchement
    $rIgn = $post('planning.ignorer_probleme', ['affectation_ids' => [$AFF_T1, $AFF_T2_CHEVAUCHE]], $admin);
    $check('planning.ignorer_probleme OK', $rIgn['status'] === 200);

    $rProb2 = $post('planning.problemes', [], $admin);
    $types2 = array_column($rProb2['body']['data']['problemes'] ?? [], 'type');
    $check('après « Garder ainsi », le chevauchement est masqué',
        !in_array('chevauchement', $types2, true) && count($types2) === 2
    );

    // Modifier l'heure sur T2 : 09:30 (chevauche encore) -> conflit_ignore remis à 0, problème réapparaît
    $rMod1 = $post('planning.modifier', [
        'affectation_id' => $AFF_T2_CHEVAUCHE,
        'date' => $d1,
        'depart_prevu' => '09:30',
        'chauffeur_id' => $CH_KARIM,
        'confirmer_conflit' => true,
    ], $admin);
    $check('modifier heure avec chevauchement → succès avec confirmer_conflit', $rMod1['status'] === 200);

    $rProb3 = $post('planning.problemes', [], $admin);
    $types3 = array_column($rProb3['body']['data']['problemes'] ?? [], 'type');
    $check('modifier heure remet conflit_ignore = 0 : chevauchement réapparaît si encore en conflit',
        in_array('chevauchement', $types3, true)
    );

    // Modifier l'heure sur T2 : 14:00 (ne chevauche plus 08:30–12:40) -> problème disparaît
    $rMod2 = $post('planning.modifier', [
        'affectation_id' => $AFF_T2_CHEVAUCHE,
        'date' => $d1,
        'depart_prevu' => '14:00',
        'chauffeur_id' => $CH_KARIM,
    ], $admin);
    $check('modifier heure sans chevauchement → 200 sans confirmer_conflit', $rMod2['status'] === 200);

    $rProb4 = $post('planning.problemes', [], $admin);
    $types4 = array_column($rProb4['body']['data']['problemes'] ?? [], 'type');
    $check('problème chevauchement supprimé quand l’heure ne chevauche plus',
        !in_array('chevauchement', $types4, true)
    );

    // Lot D check rapide : bureau.compteurs
    $rCpt = $post('bureau.compteurs', [], $admin);
    $cpt = $rCpt['body']['data'] ?? [];
    $check('bureau.compteurs renvoie points, tournees et problemes',
        $rCpt['status'] === 200
        && ($cpt['points'] ?? -1) === 1
        && ($cpt['tournees'] ?? -1) === 4
        && ($cpt['problemes'] ?? -1) === 2,
        json_encode($cpt)
    );

    // === v119 : Performance listerProblemes sur 150 affectations / 30 jours ===
    if (!class_exists('CountingPdo')) {
        eval('final class CountingPdo extends \PDO {
            public int $requetes = 0;
            public function prepare(string $query, array $options = []): \PDOStatement|false {
                $this->requetes++;
                return parent::prepare($query, $options);
            }
            public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): \PDOStatement|false {
                $this->requetes++;
                return $fetchMode === null ? parent::query($query) : parent::query($query, $fetchMode, ...$fetchModeArgs);
            }
        }');
    }

    $ponctuellesIds = [];
    $insTtPonc = $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 1)');
    $insLinkPonc = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, 0, 0)');
    for ($k = 1; $k <= 30; $k++) {
        $ttId = sprintf('bbbb1111-1111-4111-8111-%012d', $k);
        $ponctuellesIds[] = $ttId;
        $insTtPonc->execute([$ttId, $ENT, "Ponctuelle $k"]);
        $insLinkPonc->execute([$ttId, $L1]);
    }
    $tousTtIds = array_merge([$T1, $T2, $T_MATIN, $T_SANS_PT], $ponctuellesIds);
    for ($idx = 0; $idx < 150; $idx++) {
        $jourOffset = ($idx % 25) + 5; // dans la fenêtre [aujourd'hui, +30 jours]
        $dateIso = date('Y-m-d', strtotime("+{$jourOffset} days"));
        $ttId = $tousTtIds[$idx % count($tousTtIds)];
        $chauffeurId = ($idx % 2 === 0) ? $CH_KARIM : $CH_SARA;
        $heure = sprintf('%02d:00:00', 5 + (($idx * 3) % 12));
        $affId = sprintf('cccc9999-9999-4999-8999-%012d', $idx + 1);
        $insAff->execute([$affId, $ENT, $dateIso, $ttId, $chauffeurId, $heure, 'prevue']);
    }

    $countingPdo = new \CountingPdo(
        'mysql:dbname=' . $testDb . ';charset=utf8mb4',
        (string) ($rootConfig['db']['user'] ?? 'root'),
        (string) ($rootConfig['db']['password'] ?? ''),
        [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]
    );
    $conflitPerf = new \PrimeLogistics\Services\ConflitHoraireService($countingPdo);
    $countingPdo->requetes = 0;
    $resPerf = $conflitPerf->listerProblemes($ENT);
    $nbRequetes = $countingPdo->requetes;
    $check('listerProblemes sur 150+ affectations utilise au plus 6 requêtes SQL',
        $nbRequetes <= 6 && ($resPerf['total'] ?? 0) > 0,
        "requetes=$nbRequetes, total=" . ($resPerf['total'] ?? 0)
    );

    // Vérifie l'équivalence exacte entre calcul groupé et calcul unitaire historique.
    $statsRef = new \PrimeLogistics\Services\TourTypeStatsService($pdo);
    $dureesGroupees = $statsRef->dureesEstimeesTourneesTypes($ENT, $tousTtIds);
    $identique = true;
    foreach ($tousTtIds as $tid) {
        if (($dureesGroupees[$tid] ?? -1) !== $statsRef->dureeEstimeeTourneeType($ENT, $tid)) {
            $identique = false;
            break;
        }
    }
    $check('dureesEstimeesTourneesTypes identique au calcul unitaire pour chaque tournée type', $identique);
} finally {
    if (isset($server)) {
        testServerStop($server);
    }
}

echo PHP_EOL . "$checks contrôle(s), $failures échec(s)" . PHP_EOL;
exit($failures > 0 ? 1 : 0);
