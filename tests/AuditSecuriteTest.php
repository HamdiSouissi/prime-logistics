<?php
declare(strict_types=1);

/**
 * Audit V1.3.1 — tests de non-régression des correctifs (sans MySQL).
 *
 * SEC-01 base injoignable → 503 (plus de mode sans compte), SEC-02 bombe zip,
 * SEC-05 formules CSV, SEC-03/SEC-14 détection HTTPS derrière proxy, SEC-10
 * CF-Connecting-IP, SEC-04 Roles fail-closed, SEC-08 méthode HTTP, QUA-02
 * minuit et changement d'heure.
 *
 * Exécution : php tests/AuditSecuriteTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Security\Roles;
use PrimeLogistics\Services\ScheduleFileService;
use PrimeLogistics\Services\TimeWindowPlanner;

const AUDIT_PORT = 8019;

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

// ---------------------------------------------------------------- SEC-04
$check('SEC-04 : action inconnue refusée (fail-closed)', Roles::permis('inconnue.admin', 'admin') === false);
$check('SEC-04 : users.create réservé à l’admin', Roles::permis('users.create', 'admin') && !Roles::permis('users.create', 'chauffeur'));
$check('SEC-04 : ping/login/logout publics', Roles::publique('ping') && Roles::publique('auth.login') && Roles::publique('auth.logout') && !Roles::publique('optimize'));
$check('SEC-09 : auth.logout exige le CSRF', Roles::ecrit('auth.logout'));

// ---------------------------------------------------------------- SEC-02
if (class_exists(ZipArchive::class)) {
    $service = new ScheduleFileService();
    $temp = tempnam(sys_get_temp_dir(), 'bomb');
    $zip = new ZipArchive();
    $zip->open($temp, ZipArchive::OVERWRITE);
    // 12 Mo très répétitifs : quelques Ko une fois compressés.
    $ligne = '<row><c t="inlineStr"><is><t>' . str_repeat('A', 1000) . '</t></is></c></row>';
    $zip->addFromString('xl/worksheets/sheet1.xml', '<worksheet><sheetData>' . str_repeat($ligne, 12000) . '</sheetData></worksheet>');
    $zip->close();
    $bytes = (string) file_get_contents($temp);
    unlink($temp);
    $check('SEC-02 : archive de test sous la limite de 2 Mo', strlen($bytes) < ScheduleFileService::MAX_BYTES, (string) strlen($bytes));
    $message = '';
    try {
        $service->parse('bombe.xlsx', $bytes);
    } catch (InvalidArgumentException $e) {
        $message = $e->getMessage();
    }
    $check('SEC-02 : bombe zip refusée avant décompression complète', str_contains($message, 'trop volumineux'), $message);

    // Trop de lignes : arrêt pendant la lecture.
    $temp = tempnam(sys_get_temp_dir(), 'rows');
    $zip = new ZipArchive();
    $zip->open($temp, ZipArchive::OVERWRITE);
    $rows = '<row><c t="inlineStr"><is><t>Adresse</t></is></c></row>';
    for ($i = 0; $i < 700; $i++) {
        $rows .= '<row><c t="inlineStr"><is><t>' . $i . ' rue Test</t></is></c></row>';
    }
    $zip->addFromString('xl/worksheets/sheet1.xml', '<worksheet><sheetData>' . $rows . '</sheetData></worksheet>');
    $zip->close();
    $message = '';
    try {
        $service->parse('lignes.xlsx', (string) file_get_contents($temp));
    } catch (InvalidArgumentException $e) {
        $message = $e->getMessage();
    }
    unlink($temp);
    $check('SEC-02 : plus de 500 lignes refusé', str_contains($message, 'plus de 500'), $message);

    // Le modèle officiel reste lisible.
    $modele = $service->parse('modele.xlsx', $service->buildXlsx(ScheduleFileService::modelRows()));
    $check('SEC-02 : modèle XLSX toujours lisible', $modele['count'] === 2, (string) $modele['count']);
}

// ---------------------------------------------------------------- SEC-05
$service = new ScheduleFileService();
$csv = $service->buildCsv([
    ScheduleFileService::HEADERS,
    ['Tournée 1', '=HYPERLINK("http://x","clic")', '', '1 rue A, Lyon', 'Magasin', '', '', '', '+33 6 12 34 56 78', '@SUM(A1)', "-2+3"],
]);
$check('SEC-05 : =formule neutralisée', str_contains($csv, "\"'=HYPERLINK(\"\"http://x\"\",\"\"clic\"\")\""));
$check('SEC-05 : + - @ neutralisés', str_contains($csv, "'+33 6 12 34 56 78") && str_contains($csv, "'@SUM(A1)") && str_contains($csv, "'-2+3"));
$check('SEC-05 : texte ordinaire intact', str_contains($csv, ';1 rue A, Lyon;') || str_contains($csv, ';"1 rue A, Lyon";'));
$relu = $service->parse('export.csv', $csv);
$check('SEC-05 : réimport — téléphone rendu sans apostrophe', ($relu['rows'][0]['telephone'] ?? '') === '+33 6 12 34 56 78', (string) ($relu['rows'][0]['telephone'] ?? ''));
$check('SEC-05 : neutraliserFormule sur tabulation / retour chariot', ScheduleFileService::neutraliserFormule("\tx") === "'\tx" && ScheduleFileService::neutraliserFormule("\rx") === "'\rx");

// ------------------------------------------------------- SEC-03 / SEC-14 / SEC-10
$sauvegardeServeur = $_SERVER;
$_SERVER = ['REMOTE_ADDR' => '127.0.0.1', 'HTTP_X_FORWARDED_PROTO' => 'https'];
$check('SEC-03 : HTTPS reconnu derrière proxy local (X-Forwarded-Proto)', Request::estHttps());
$_SERVER = ['REMOTE_ADDR' => '127.0.0.1', 'HTTP_CF_VISITOR' => '{"scheme":"https"}'];
$check('SEC-03 : HTTPS reconnu via CF-Visitor', Request::estHttps());
$_SERVER = ['REMOTE_ADDR' => '203.0.113.9', 'HTTP_X_FORWARDED_PROTO' => 'https'];
$check('SEC-03 : en-tête forgé par un client direct ignoré', !Request::estHttps());
$_SERVER = ['REMOTE_ADDR' => '203.0.113.9', 'HTTPS' => 'on', 'HTTP_HOST' => 'prime.example'];
$check('SEC-03 : cookie Secure en HTTPS direct', \PrimeLogistics\Services\AuthService::optionsCookie()['secure'] === true);

$configTest = static function (array $app): string {
    $chemin = testConfigFile('audit-cf', '<?php return ' . var_export(['app' => $app], true) . ';');

    return $chemin;
};
Config::load($configTest(['env' => 'prod']));
$_SERVER = ['REMOTE_ADDR' => '127.0.0.1', 'HTTP_CF_CONNECTING_IP' => '198.51.100.7'];
$check('SEC-10 : CF-Connecting-IP ignoré en prod par défaut', (new Request())->ip() === '127.0.0.1', (new Request())->ip());
Config::load($configTest(['env' => 'prod', 'trust_cf_header' => true]));
$check('SEC-10 : CF-Connecting-IP lu si trust_cf_header', (new Request())->ip() === '198.51.100.7');
Config::load($configTest(['env' => 'dev']));
$check('SEC-10 : CF-Connecting-IP lu en dev (tunnel local)', (new Request())->ip() === '198.51.100.7');
Config::load($configTest(['env' => 'prod', 'trust_proxy_headers' => false]));
$_SERVER = ['REMOTE_ADDR' => '203.0.113.10', 'HTTP_X_FORWARDED_FOR' => '1.2.3.4, 9.9.9.9'];
$check('SEC-10 : X-Forwarded-For ignoré si trust_proxy_headers = false', (new Request())->ip() === '203.0.113.10', (new Request())->ip());
Config::load($configTest(['env' => 'prod', 'trust_proxy_headers' => true]));
$check('SEC-10 : X-Forwarded-For (dernière IP) lu si trust_proxy_headers = true', (new Request())->ip() === '9.9.9.9', (new Request())->ip());
$_SERVER = ['REMOTE_ADDR' => '203.0.113.10', 'HTTP_X_FORWARDED_FOR' => '1.2.3.4, pas-une-ip'];
$check('SEC-10 : X-Forwarded-For dernière IP invalide → repli REMOTE_ADDR', (new Request())->ip() === '203.0.113.10', (new Request())->ip());
$_SERVER = $sauvegardeServeur;

// ---------------------------------------------------------------- QUA-02
$tz = new DateTimeZone('Europe/Paris');
// Départ 22:00, 3 h de route : arrivée 01:00 le lendemain sur un créneau 08:00–12:00.
$planner = new TimeWindowPlanner([[0, 10800], [10800, 0]], [['start' => '08:00', 'end' => '12:00']], [600], new DateTimeImmutable('2026-12-07 22:00', $tz));
$sim = $planner->simulate([0]);
$check('QUA-02 : arrivée après minuit = retard (pas une avance)', $sim['lateS'][0] > 0 && $sim['waitS'][0] === 0.0 && $sim['windowOk'][0] === false, json_encode($sim['lateS']) . ' ' . json_encode($sim['waitS']));
// Départ 05:00, arrivée 06:00 : attente jusqu'à 08:00 (comportement inchangé).
$planner = new TimeWindowPlanner([[0, 3600], [3600, 0]], [['start' => '08:00', 'end' => '12:00']], [600], new DateTimeImmutable('2026-12-07 05:00', $tz));
$sim = $planner->simulate([0]);
$check('QUA-02 : avance avant ouverture → attente de 2 h', abs($sim['waitS'][0] - 7200.0) < 1 && $sim['windowOk'][0] === true);
// Copie de semaine au changement d'heure (29/03/2027) : écart en jours calendaires.
$lundi = (new DateTimeImmutable('2027-04-01'))->modify('monday this week')->format('Y-m-d');
$check('QUA-02 : lundi de la semaine du passage à l’heure d’été', $lundi === '2027-03-29', $lundi);
$check('QUA-02 : lundi précédent sans dérive d’une heure', (new DateTimeImmutable('2027-04-05'))->modify('-7 days')->format('Y-m-d') === '2027-03-29');

// ------------------------------------------------- SEC-01 / SEC-08 (serveur réel)
$configBaseMorte = testConfigFile('audit-db', '<?php return ' . var_export([
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:' . AUDIT_PORT], 'trust_proxy_headers' => true, 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:9', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none'],
    'ai' => ['enabled' => false],
    // Port fermé : MySQL injoignable.
    'db' => ['host' => '127.0.0.1', 'port' => 9, 'name' => 'prime_inexistante', 'user' => 'x', 'password' => 'x'],
], true) . ';');
$serveur = testServerStart(AUDIT_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $configBaseMorte], __DIR__ . '/..');
$pret = testServerWait($serveur);
$check('serveur de test démarré', $pret);
if ($pret) {
    $appel = static function (string $action, string $methode = 'POST', array $extraHeaders = []): array {
        $handle = curl_init('http://127.0.0.1:' . AUDIT_PORT . '/api/?action=' . $action);
        curl_setopt_array($handle, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST => $methode,
            CURLOPT_POSTFIELDS => $methode === 'POST' ? json_encode(['text' => 'test', 'depot' => ['lat' => 45.7, 'lng' => 4.8], 'stops' => []]) : null,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_HTTPHEADER => array_merge(
                ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . AUDIT_PORT],
                $extraHeaders
            ),
        ]);
        $raw = curl_exec($handle);
        $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        curl_close($handle);

        return ['status' => $status, 'body' => is_string($raw) ? (json_decode($raw, true) ?? []) : []];
    };
    foreach (['optimize', 'scan_address', 'parse-addresses', 'geocode', 'export'] as $action) {
        $r = $appel($action);
        $check('SEC-01 : ' . $action . ' avec MySQL injoignable → 503', $r['status'] === 503
            && ($r['body']['error']['code'] ?? '') === 'DATABASE_UNAVAILABLE', 'HTTP ' . $r['status']);
    }
    $r = $appel('ping', 'GET');
    $check('SEC-08 : ping reste accessible en GET', $r['status'] === 200);
    $r = $appel('optimize', 'GET');
    $check('SEC-08 : GET sur optimize → 405', $r['status'] === 405, 'HTTP ' . $r['status']);

    // 21 connexions auth.login avec 1re IP falsifiée différente à chaque essai, mais même dernière IP (proxy 9.9.9.9)
    $rlFile = __DIR__ . '/../storage/cache/rate-limit/auth.login-' . hash('sha256', 'ip:9.9.9.9') . '.json';
    @unlink($rlFile);
    $statuses = [];
    for ($i = 1; $i <= 21; $i++) {
        $resLogin = $appel('auth.login', 'POST', ["X-Forwarded-For: 1.2.3.{$i}, 9.9.9.9"]);
        $statuses[] = $resLogin['status'];
    }
    @unlink($rlFile);
    $vingtPremieresSans429 = count(array_filter(array_slice($statuses, 0, 20), static fn (int $s): bool => $s !== 429)) === 20;
    $check('SEC-10 : 20 premiers auth.login acceptés malgré XFF falsifié', $vingtPremieresSans429);
    $check('SEC-10 : 21e auth.login avec 1re IP changée → 429', $statuses[20] === 429, 'HTTP ' . $statuses[20]);

    testServerStop($serveur);
}

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
