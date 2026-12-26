<?php
declare(strict_types=1);

/**
 * V1.6 — Suite serveur complète de la lettre de voiture (Lot 3, scénarios 1 à 10 + migrations).
 * Base `prime_logistics_test`, serveur HTTP de test sur le port 8055.
 * Exécution : php tests/LettreVoitureTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Services\LettreVoitureService;

const LV_PORT = 8055;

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

try {
    $root = new PDO(
        sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306)),
        (string) ($db['user'] ?? 'root'),
        (string) ($db['password'] ?? ''),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
} catch (Throwable $e) {
    echo 'MySQL indisponible : suite ignorée (' . $e->getMessage() . ")\n";
    exit(0);
}

$testDb = 'prime_logistics_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo = new PDO(
    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306), $testDb),
    (string) ($db['user'] ?? 'root'),
    (string) ($db['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);
$migrations = glob(__DIR__ . '/../database/migrations/*.sql') ?: [];
sort($migrations);
foreach ($migrations as $file) {
    $pdo->exec((string) file_get_contents($file));
}

$uuid = static fn (): string => sprintf(
    '%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x',
    random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff),
    random_int(0, 0xfff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xffff)
);

// ==== 2. Validations unitaires SIREN (Luhn), TVA, immatriculations ====
$check('2. SIREN valide (732829320)', LettreVoitureService::sirenValide('732829320'));
$check('2. SIREN clé Luhn invalide (732829321)', !LettreVoitureService::sirenValide('732829321'));
$check('2. TVA valide (FR40303265045)', LettreVoitureService::tvaValide('FR40303265045'));
$check('2. TVA invalide (DE123)', !LettreVoitureService::tvaValide('DE123'));
$check('2. immatriculation SIV normalisée', LettreVoitureService::normaliserImmatriculation('ab 123 cd') === 'AB-123-CD');
$check('2. immatriculation ancien format normalisée', LettreVoitureService::normaliserImmatriculation('1234 ab 69') === '1234 AB 69');
$check('2. immatriculation invalide rejetée', LettreVoitureService::normaliserImmatriculation('INVALID') === null);

$ENT = $uuid();
$ENT2 = $uuid();
$ADMIN = $uuid();
$PREP = $uuid();
$CHAUF1 = $uuid();
$CHAUF2 = $uuid();
$ADMIN2 = $uuid();
$TT = $uuid();
$today = date('Y-m-d');

$pdo->prepare('INSERT INTO entreprises (id, nom, depot_label) VALUES (?, ?, ?), (?, ?, NULL)')->execute([$ENT, 'Prime LV', '15 Rue du Dépôt, 69007 Lyon', $ENT2, 'Autre LV']);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$insUser->execute([$ADMIN, $ENT, 'Admin LV', 'admin.lv@test.fr', password_hash('SecretAdmin1', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$PREP, $ENT, 'Prep LV', 'prep.lv@test.fr', password_hash('SecretPrep1', PASSWORD_DEFAULT), 'preparateur']);
$insUser->execute([$CHAUF1, $ENT, 'Karim LV', 'karim.lv@test.fr', password_hash('SecretChauf1', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$CHAUF2, $ENT, 'Sami LV', 'sami.lv@test.fr', password_hash('SecretChauf2', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$ADMIN2, $ENT2, 'Admin Autre', 'admin2.lv@test.fr', password_hash('SecretAdmin2', PASSWORD_DEFAULT), 'admin']);

$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT, $ENT, 'Tournée LV']);
$lieuxIds = [];
$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, numero, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insTtl = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
for ($i = 0; $i < 3; $i++) {
    $lid = $uuid();
    $lieuxIds[] = $lid;
    $nom = $i === 0 ? 'Boulangerie Cœur d’Or — 12 € ★' : "Magasin Client " . ($i + 1);
    $insLieu->execute([$lid, $ENT, $nom, 'M' . ($i + 1), (10 + $i) . ' Rue de l’Étoile, 69007 Lyon', 45.75 + $i * 0.01, 4.84, 'magasin']);
    $insTtl->execute([$TT, $lid, $i]);
}

$aff = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, '06:00:00', 'prevue')")
    ->execute([$aff, $ENT, $today, $CHAUF1, $TT]);

$mediaDirEnt = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'medias' . DIRECTORY_SEPARATOR . $ENT;
$rrmdir = static function (string $dir) use (&$rrmdir): void {
    if (!is_dir($dir)) {
        return;
    }
    foreach (scandir($dir) ?: [] as $e) {
        if ($e === '.' || $e === '..') {
            continue;
        }
        $p = $dir . DIRECTORY_SEPARATOR . $e;
        is_dir($p) ? $rrmdir($p) : @unlink($p);
    }
    @rmdir($dir);
};

$testConfig = sprintf(<<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'rate_limit' => ['auth' => ['login' => 200]],
    'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, LV_PORT, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306),
    var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
$testConfigPath = testConfigFile('lettre-voiture', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath, $mediaDirEnt, $rrmdir): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
    $rrmdir($mediaDirEnt);
});

$server = testServerStart(LV_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
$server2 = testServerStart(LV_PORT + 100, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
$ready = testServerWait($server) && testServerWait($server2);
$check('2 serveurs PHP de test démarrés (vraie concurrence Windows)', $ready);
if (!$ready) {
    exit(1);
}

$post = static function (string $action, array $body, ?array $session = null): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . LV_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $ch = curl_init('http://127.0.0.1:' . LV_PORT . '/api/?action=' . $action);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 30, CURLOPT_HTTPHEADER => $headers, CURLOPT_PROXY => '',
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'raw' => (string) $raw];
};
$getPdf = static function (string $id, ?array $session = null): array {
    $headers = ['Origin: http://127.0.0.1:' . LV_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
    }
    $respHeaders = [];
    $ch = curl_init('http://127.0.0.1:' . LV_PORT . '/api/?action=lettrevoiture.pdf&id=' . rawurlencode($id));
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30, CURLOPT_HTTPHEADER => $headers, CURLOPT_PROXY => '',
        CURLOPT_HEADERFUNCTION => static function ($ch, $line) use (&$respHeaders): int {
            if (str_contains($line, ':')) {
                [$k, $v] = explode(':', $line, 2);
                $respHeaders[strtolower(trim($k))] = trim($v);
            }

            return strlen($line);
        },
    ]);
    $raw = (string) curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    return ['status' => $status, 'raw' => $raw, 'headers' => $respHeaders];
};
$login = static function (string $email, string $password): array {
    $ch = curl_init('http://127.0.0.1:' . LV_PORT . '/api/?action=auth.login');
    $cookie = null;
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 10, CURLOPT_PROXY => '',
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . LV_PORT],
        CURLOPT_HEADERFUNCTION => static function ($ch, $line) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($line);
        },
    ]);
    $raw = curl_exec($ch);
    curl_close($ch);
    $body = is_string($raw) ? json_decode($raw, true) : [];

    return ['cookie' => (string) $cookie, 'csrf' => (string) ($body['data']['csrf'] ?? '')];
};

$sAdmin = $login('admin.lv@test.fr', 'SecretAdmin1');
$sPrep = $login('prep.lv@test.fr', 'SecretPrep1');
$sChauf1 = $login('karim.lv@test.fr', 'SecretChauf1');
$sChauf2 = $login('sami.lv@test.fr', 'SecretChauf2');
$sAdmin2 = $login('admin2.lv@test.fr', 'SecretAdmin2');

// ==== 3. Priorité des valeurs : chauffeur > bureau > dépôt ====
$post('transport.defaut.save', ['defaut' => [
    'societe_nom' => 'Prime Bureau', 'societe_adresse' => '1 Rue Bureau', 'societe_cp' => '69007', 'societe_ville' => 'Lyon',
    'societe_siren' => '732829320', 'expediteur_nom' => 'Expéditeur Bureau', 'marchandise_nature' => 'Produits frais',
]], $sAdmin);
$post('transport.profil.save', ['profil' => [
    'conducteur_nom' => 'Benali', 'conducteur_prenom' => 'Karim', 'immatriculation' => 'ab-123-cd',
    'societe_nom' => 'Prime Perso',
]], $sChauf1);
$rProf = $post('transport.profil', [], $sChauf1);
$eff = $rProf['body']['data']['effectif'] ?? [];
$check('3. priorité chauffeur > bureau > dépôt',
    ($eff['societe_nom'] ?? '') === 'Prime Perso'
    && ($eff['expediteur_nom'] ?? '') === 'Expéditeur Bureau'
    && ($eff['chargement_adresse'] ?? '') === '15 Rue du Dépôt, 69007 Lyon',
    json_encode($eff)
);

// ==== 1. Mentions obligatoires retirées une par une -> 422 LV_INCOMPLETE ====
$quantitesCompletes = [
    $lieuxIds[0] => ['cagettes' => 4, 'poids_kg' => 35.5],
    $lieuxIds[1] => ['cagettes' => 6, 'poids_kg' => 50],
    $lieuxIds[2] => ['cagettes' => 2, 'poids_kg' => 18],
];
// Retire immatriculation -> manquant immatriculation
$post('transport.profil.save', ['profil' => ['immatriculation' => '']], $sChauf1);
$rManq1 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $aff, 'quantites' => $quantitesCompletes], $sChauf1);
$champsManq1 = array_column($rManq1['body']['error']['details']['manquants'] ?? [], 'champ');
$check('1. immatriculation manquante -> 422 LV_INCOMPLETE', $rManq1['status'] === 422 && ($rManq1['body']['error']['code'] ?? '') === 'LV_INCOMPLETE' && in_array('immatriculation', $champsManq1, true));

// Remet immatriculation, retire SIREN -> manquant societe_siren
$post('transport.profil.save', ['profil' => ['immatriculation' => 'AB-123-CD']], $sChauf1);
$post('transport.defaut.save', ['defaut' => [
    'societe_nom' => 'Prime Bureau', 'societe_adresse' => '1 Rue Bureau', 'societe_cp' => '69007', 'societe_ville' => 'Lyon',
    'expediteur_nom' => 'Expéditeur Bureau', 'marchandise_nature' => 'Produits frais',
]], $sAdmin);
$rManq2 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $aff, 'quantites' => $quantitesCompletes], $sChauf1);
$champsManq2 = array_column($rManq2['body']['error']['details']['manquants'] ?? [], 'champ');
$check('1. SIREN/TVA manquant -> 422 LV_INCOMPLETE', $rManq2['status'] === 422 && in_array('societe_siren', $champsManq2, true));

// Remet TVA (sans SIREN : TVA seule suffit)
$post('transport.defaut.save', ['defaut' => [
    'societe_nom' => 'Prime Bureau', 'societe_adresse' => '1 Rue Bureau', 'societe_cp' => '69007', 'societe_ville' => 'Lyon',
    'societe_tva' => 'FR40303265045', 'expediteur_nom' => 'Expéditeur Bureau', 'marchandise_nature' => 'Produits frais',
]], $sAdmin);

// Sans cagettes -> manquant cagettes
$rManq3 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $aff, 'quantites' => []], $sChauf1);
$champsManq3 = array_column($rManq3['body']['error']['details']['manquants'] ?? [], 'champ');
$check('1. cagettes manquantes -> 422 LV_INCOMPLETE', $rManq3['status'] === 422 && in_array('cagettes', $champsManq3, true));

// ==== 4. Mêmes données -> même lettre ; données changées -> nouveau numéro, ancienne remplacée ====
$rGen1 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $aff, 'quantites' => $quantitesCompletes], $sChauf1);
$lv1 = $rGen1['body']['data']['lettre'] ?? null;
$check('4. génération lettre tournée complète -> 200', $rGen1['status'] === 200 && is_array($lv1) && str_starts_with((string) ($lv1['numero'] ?? ''), 'LV-'), $rGen1['raw']);

$rGen1Bis = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $aff, 'quantites' => $quantitesCompletes], $sChauf1);
$check('4. mêmes données -> renvoie la même lettre', ($rGen1Bis['body']['data']['lettre']['id'] ?? '') === ($lv1['id'] ?? 'x'));

$quantitesModif = $quantitesCompletes;
$quantitesModif[$lieuxIds[0]]['cagettes'] = 9;
$rGen2 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $aff, 'quantites' => $quantitesModif], $sChauf1);
$lv2 = $rGen2['body']['data']['lettre'] ?? null;
$statutLv1 = (string) $pdo->query("SELECT statut FROM lettres_voiture WHERE id = '{$lv1['id']}'")->fetchColumn();
$check('4. données changées -> nouveau numéro, ancienne remplacee',
    $rGen2['status'] === 200 && ($lv2['id'] ?? '') !== ($lv1['id'] ?? '') && $statutLv1 === 'remplacee',
    "lv1={$lv1['numero']} lv2=" . ($lv2['numero'] ?? '') . " statut1={$statutLv1}"
);

// ==== 5. Générations simultanées -> numéros uniques qui se suivent ====
$mh = curl_multi_init();
$chs = [];
for ($k = 0; $k < 3; $k++) {
    $qSim = $quantitesModif;
    $qSim[$lieuxIds[0]]['cagettes'] = 20 + $k;
    $portSim = ($k % 2 === 0) ? LV_PORT : (LV_PORT + 100);
    $ch = curl_init('http://127.0.0.1:' . $portSim . '/api/?action=lettrevoiture.generer');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['type' => 'tournee', 'affectation_id' => $aff, 'quantites' => $qSim]),
        CURLOPT_TIMEOUT => 30, CURLOPT_PROXY => '',
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json', 'X-Requested-With: PrimeLogistics',
            'Origin: http://127.0.0.1:' . LV_PORT, 'Cookie: pl_session=' . $sChauf1['cookie'], 'X-CSRF-Token: ' . $sChauf1['csrf'],
        ],
    ]);
    curl_multi_add_handle($mh, $ch);
    $chs[] = $ch;
}
do {
    $stMh = curl_multi_exec($mh, $running);
    if ($running) {
        curl_multi_select($mh, 0.2);
    }
} while ($running && $stMh === CURLM_OK);
$numsSim = [];
foreach ($chs as $ch) {
    $b = json_decode((string) curl_multi_getcontent($ch), true);
    if (!empty($b['data']['lettre']['numero'])) {
        $numsSim[] = (string) $b['data']['lettre']['numero'];
    }
    curl_multi_remove_handle($mh, $ch);
    curl_close($ch);
}
curl_multi_close($mh);
$check('5. générations simultanées : 3 numéros uniques', count(array_unique($numsSim)) === 3, implode(', ', $numsSim));

// ==== 6. Lettre d'un seul point : aucun autre client dans donnees ni dans le PDF ====
$rPt = $post('lettrevoiture.generer', ['type' => 'point', 'affectation_id' => $aff, 'lieu_id' => $lieuxIds[0], 'quantites' => [$lieuxIds[0] => ['cagettes' => 3]]], $sChauf1);
$lvPt = $rPt['body']['data']['lettre'] ?? null;
$pdfPt = $getPdf((string) ($lvPt['id'] ?? ''), $sChauf1);
$check('6. lettre point seul : 1 seul destinataire, aucun autre client',
    $rPt['status'] === 200
    && count($lvPt['donnees']['destinataires'] ?? []) === 1
    && !str_contains(json_encode($lvPt['donnees']), 'Magasin Client 2')
    && $pdfPt['status'] === 200 && str_starts_with($pdfPt['raw'], '%PDF-')
);

// ==== 7. PDF : %PDF-, Content-Type, nom de fichier, 50 points, accents/œ/€/hors Win-1252 ====
$check('7. en-têtes PDF corrects (Content-Type, Content-Disposition, Cache-Control)',
    str_contains($pdfPt['headers']['content-type'] ?? '', 'application/pdf')
    && str_contains($pdfPt['headers']['content-disposition'] ?? '', 'Lettre-de-voiture_' . ($lvPt['numero'] ?? ''))
    && str_contains($pdfPt['headers']['cache-control'] ?? '', 'no-store')
);
// PDF de 50 points
$tt50 = $uuid();
$aff50 = $uuid();
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$tt50, $ENT, 'Tournée 50']);
$q50 = [];
for ($i = 0; $i < 50; $i++) {
    $lid = $uuid();
    $insLieu->execute([$lid, $ENT, "Client n°" . ($i + 1) . " Cœur €", 'C' . ($i + 1), ($i + 1) . ' Avenue Émile Zola, Lyon', 45.75, 4.85, 'boutique']);
    $insTtl->execute([$tt50, $lid, $i]);
    $q50[$lid] = ['cagettes' => 2];
}
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue')")
    ->execute([$aff50, $ENT, $today, $CHAUF1, $tt50]);
$rGen50 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $aff50, 'quantites' => $q50], $sChauf1);
$pdf50 = $getPdf((string) ($rGen50['body']['data']['lettre']['id'] ?? ''), $sChauf1);
$check('7. PDF 50 points généré sans erreur (%PDF-)', $pdf50['status'] === 200 && str_starts_with($pdf50['raw'], '%PDF-') && strlen($pdf50['raw']) > 5000, 'octets=' . strlen($pdf50['raw']));

// ==== 8. Suppression de la tournée : la lettre reste ====
$tourSup = $uuid();
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle, statut) VALUES (?, ?, ?, ?, ?, 'Tournée LV', ?, ?, ?, 'terminee')")
    ->execute([$tourSup, $ENT, $CHAUF1, $aff, $TT, $today, "$today 06:00:00", "$today 09:00:00"]);
$pdo->prepare('UPDATE lettres_voiture SET tournee_id = ? WHERE id = ?')->execute([$tourSup, $lvPt['id']]);
$pdo->prepare('DELETE FROM tournees WHERE id = ?')->execute([$tourSup]);
$resteLv = (int) $pdo->query("SELECT COUNT(*) FROM lettres_voiture WHERE id = '{$lvPt['id']}'")->fetchColumn();
$check('8. suppression de la tournée : la lettre est conservée (ON DELETE SET NULL)', $resteLv === 1);

// ==== 9. Droits : autre chauffeur, autre entreprise, préparateur, sans session ====
$check('9. autre chauffeur refusé (PDF -> 403)', $getPdf((string) $lvPt['id'], $sChauf2)['status'] === 403);
$check('9. autre entreprise refusée (PDF -> 404)', $getPdf((string) $lvPt['id'], $sAdmin2)['status'] === 404);
$check('9. préparateur refusé (PDF -> 403)', $getPdf((string) $lvPt['id'], $sPrep)['status'] === 403);
$check('9. sans session refusé (PDF -> 401)', $getPdf((string) $lvPt['id'], null)['status'] === 401);

// ==== 10. Signature et heure de livraison affichées sans modifier donnees ====
$tourLiv = $uuid();
$arretLiv = $uuid();
$livId = $uuid();
$mediaId = $uuid();
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, statut) VALUES (?, ?, ?, ?, ?, 'Tournée LV', ?, ?, 'en_cours')")
    ->execute([$tourLiv, $ENT, $CHAUF1, $aff, $TT, $today, "$today 06:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut, fin_sur_place) VALUES (?, ?, ?, ?, 0, 'Boulangerie', '10 Rue', 'fait', ?)")
    ->execute([$arretLiv, $ENT, $tourLiv, $lieuxIds[0], "$today 08:15:00"]);
$protoId = $uuid();
$defSig = json_encode(['etapes' => [['code' => 'fin', 'actions' => [['code' => 'signature', 'bloc' => 'signature']]]]]);
$pdo->prepare("INSERT INTO protocoles (id, entreprise_id, code, nom, version, actif, definition) VALUES (?, ?, 'magasin', 'Magasin', 1, 1, ?)")
    ->execute([$protoId, $ENT, $defSig]);
$pdo->prepare("INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le, verrouille_le, responsable_nom) VALUES (?, ?, ?, ?, 1, 'verrouillee', 'fin', '[]', ?, ?, 'Mme Martin')")
    ->execute([$livId, $ENT, $arretLiv, $protoId, "$today 08:00:00", "$today 08:15:00"]);
@mkdir($mediaDirEnt, 0775, true);
$sigRel = $ENT . '/sig-test.png';
// Minimal 1x1 PNG
file_put_contents(dirname(__DIR__) . '/storage/medias/' . $sigRel, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='));
$pdo->prepare("INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, pris_le, octets) VALUES (?, ?, ?, 'fin', 'signature', 'signature', ?, ?, 70)")
    ->execute([$mediaId, $ENT, $livId, $sigRel, "$today 08:15:00"]);
$donneesAvant = (string) $pdo->query("SELECT donnees FROM lettres_voiture WHERE id = '{$lvPt['id']}'")->fetchColumn();
$rListeApres = $post('lettrevoiture.liste', ['affectation_id' => $aff], $sChauf1);
$lvPtListe = null;
foreach ($rListeApres['body']['data']['lettres'] ?? [] as $it) {
    if (($it['id'] ?? '') === $lvPt['id']) {
        $lvPtListe = $it;
    }
}
$donneesApres = (string) $pdo->query("SELECT donnees FROM lettres_voiture WHERE id = '{$lvPt['id']}'")->fetchColumn();
$livInfo = $lvPtListe['livraisons'][$lieuxIds[0]] ?? null;
$check('10. heure, responsable et signature exposés sans modifier donnees',
    $donneesAvant === $donneesApres
    && ($livInfo['responsable'] ?? '') === 'Mme Martin'
    && ($livInfo['signature_media_id'] ?? '') === $mediaId
);

// ==== 1.4 : Lettre demandée avec tournee_id inconnu (pas encore synchronisé) + affectation_id connu ====
$rNonSync = $post('lettrevoiture.apercu', ['type' => 'tournee', 'tournee_id' => $uuid(), 'affectation_id' => $aff], $sChauf1);
$check('1.4. tournee_id inconnu + affectation_id valide -> 200', $rNonSync['status'] === 200);

// ==== Point 5 : origine des cagettes (preparation vs saisie) ====
$affPrep = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, '06:00:00', 'prevue')")
    ->execute([$affPrep, $ENT, $today, $CHAUF1, $TT]);
$prepIdsTest = [];
foreach ($lieuxIds as $lid) {
    $pid = $uuid();
    $prepIdsTest[$lid] = $pid;
    $pdo->prepare("INSERT INTO preparations (id, entreprise_id, affectation_id, lieu_id, date, statut, cagettes) VALUES (?, ?, ?, ?, ?, 'prepare', 4)")
        ->execute([$pid, $ENT, $affPrep, $lid, $today]);
}
$rPrep1 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $affPrep, 'quantites' => []], $sChauf1);
$lvPrep1 = $rPrep1['body']['data']['lettre'] ?? null;
$srcPrep = $lvPrep1['donnees']['destinataires'][0]['cagettes_source'] ?? null;
$check('5. cagettes issues de la préparation marquées cagettes_source=preparation', $rPrep1['status'] === 200 && $srcPrep === 'preparation', 'source=' . var_export($srcPrep, true));

// Préparation passe de 4 à 6 : l'aperçu sans saisie manuelle doit voir 6 et une empreinte différente
$pdo->prepare('UPDATE preparations SET cagettes = 6 WHERE id = ?')->execute([$prepIdsTest[$lieuxIds[0]]]);
$rPrepAp = $post('lettrevoiture.apercu', ['type' => 'tournee', 'affectation_id' => $affPrep, 'quantites' => []], $sChauf1);
$cagAp = $rPrepAp['body']['data']['donnees']['destinataires'][0]['cagettes'] ?? null;
$empAp = (string) ($rPrepAp['body']['data']['empreinte'] ?? '');
$check('5. préparation 4 -> 6 : aperçu affiche 6 et empreinte modifiée', $cagAp === 6 && $empAp !== ($lvPrep1['empreinte'] ?? ''), "cag={$cagAp}");

// Saisie manuelle marquée cagettes_source=saisie
$rSaisie = $post('lettrevoiture.generer', ['type' => 'point', 'affectation_id' => $affPrep, 'lieu_id' => $lieuxIds[0], 'quantites' => [$lieuxIds[0] => ['cagettes' => 11]]], $sChauf1);
$srcSaisie = $rSaisie['body']['data']['lettre']['donnees']['destinataires'][0]['cagettes_source'] ?? null;
$check('5. cagettes saisies à la main marquées cagettes_source=saisie', $rSaisie['status'] === 200 && $srcSaisie === 'saisie', 'source=' . var_export($srcSaisie, true));

// ==== Point 5 (relecture) : empreinte ignore cagettes_source et passage heure prévue -> réelle ====
$affEmp = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, '06:00:00', 'prevue')")
    ->execute([$affEmp, $ENT, $today, $CHAUF1, $TT]);
foreach ($lieuxIds as $lid) {
    $pdo->prepare("INSERT INTO preparations (id, entreprise_id, affectation_id, lieu_id, date, statut, cagettes) VALUES (?, ?, ?, ?, ?, 'prepare', 4)")
        ->execute([$uuid(), $ENT, $affEmp, $lid, $today]);
}
$rEmp1 = $post('lettrevoiture.generer', ['type' => 'tournee', 'affectation_id' => $affEmp, 'quantites' => []], $sChauf1);
$empPrepa = (string) ($rEmp1['body']['data']['lettre']['empreinte'] ?? '');

// Départ réel (passage heure prévue -> réelle seul) : l'empreinte ne doit pas changer
$tourEmp = $uuid();
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, statut) VALUES (?, ?, ?, ?, ?, 'Tournée LV', ?, ?, 'en_cours')")
    ->execute([$tourEmp, $ENT, $CHAUF1, $affEmp, $TT, $today, "$today 06:17:00"]);
$arretEmpIds = [];
foreach ($lieuxIds as $idx => $lid) {
    $aid = $uuid();
    $arretEmpIds[$lid] = $aid;
    $pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, ?, 'Client', '10 Rue', 'prevu')")
        ->execute([$aid, $ENT, $tourEmp, $lid, $idx]);
}
$rEmpDepart = $post('lettrevoiture.apercu', ['type' => 'tournee', 'affectation_id' => $affEmp, 'tournee_id' => $tourEmp, 'quantites' => []], $sChauf1);
$empDepart = (string) ($rEmpDepart['body']['data']['empreinte'] ?? '');
$check('5. passage heure prévue -> heure réelle seul ne change pas l’empreinte', $empPrepa !== '' && $empDepart === $empPrepa, "avant={$empPrepa} apres={$empDepart}");

// Chargement validé à 4 cagettes (cagettes_source passe de preparation à chargement + prise_en_charge = fin chargement) : empreinte identique
$chgEmp = $uuid();
$pdo->prepare("INSERT INTO chargements (id, entreprise_id, tournee_id, protocole_id, statut, debut, fin) VALUES (?, ?, ?, ?, 'valide', ?, ?)")
    ->execute([$chgEmp, $ENT, $tourEmp, $protoId, "$today 06:05:00", "$today 06:22:00"]);
foreach ($lieuxIds as $lid) {
    $pdo->prepare('INSERT INTO chargement_cagettes (chargement_id, arret_id, nombre) VALUES (?, ?, 4)')
        ->execute([$chgEmp, $arretEmpIds[$lid]]);
}
$rEmpChg = $post('lettrevoiture.apercu', ['type' => 'tournee', 'affectation_id' => $affEmp, 'tournee_id' => $tourEmp, 'quantites' => []], $sChauf1);
$empChg = (string) ($rEmpChg['body']['data']['empreinte'] ?? '');
$srcChg = $rEmpChg['body']['data']['donnees']['destinataires'][0]['cagettes_source'] ?? null;
$check('5. préparation 4 puis chargement 4 : même empreinte (cagettes_source exclu)', $srcChg === 'chargement' && $empChg === $empPrepa, "src={$srcChg} avant={$empPrepa} apres={$empChg}");

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
