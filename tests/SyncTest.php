<?php
declare(strict_types=1);

/**
 * V1.2 M3 — SyncTest : idempotence, événements dans le désordre, tournée faite
 * entièrement hors ligne puis envoyée, statut d'affectation, durée apprise.
 * Base de test prime_logistics_test. MySQL absent : « MySQL indisponible ».
 */
require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\SyncService;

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
$config = require $configPath;
$root = new PDO(
    sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $config['db']['host'] ?? '127.0.0.1', (int) ($config['db']['port'] ?? 3306)),
    (string) ($config['db']['user'] ?? 'root'),
    (string) ($config['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
$testDb = 'prime_logistics_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
register_shutdown_function(static function () use ($root, $testDb): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
});

$pdo = new PDO('mysql:dbname=' . $testDb . ';charset=utf8mb4',
    (string) ($config['db']['user'] ?? 'root'),
    (string) ($config['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
foreach (glob(__DIR__ . '/../database/migrations/*.sql') ?: [] as $file) {
    $pdo->exec(file_get_contents($file));
}

$ENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
$KARIM = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
$LIEU1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
$LIEU2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
$TYPE1 = 'ffff1111-1111-4111-8111-111111111111';
$ARRET1 = 'aaaa1111-1111-4111-8111-111111111111';
$ARRET2 = 'aaaa2222-2222-4222-8222-222222222222';
$TOUR = 'aaaa9999-9999-4999-8999-999999999999';

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Entreprise B']);
$insertUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insertUser->execute([Repository::uuid(), $ENT_A, 'Admin A', 'admin.a@test.fr', password_hash('MotDePasseA1', PASSWORD_DEFAULT), 'admin']);
$insertUser->execute([$KARIM, $ENT_A, 'Karim B.', 'karim.a@test.fr', password_hash('MotDePasseA2', PASSWORD_DEFAULT), 'chauffeur']);
$SAMI = '99999999-9999-4999-8999-999999999999';
$insertUser->execute([$SAMI, $ENT_A, 'Sami D.', 'sami.a@test.fr', password_hash('MotDePasseA3', PASSWORD_DEFAULT), 'chauffeur']);
$insertUser->execute([Repository::uuid(), $ENT_B, 'Leila B', 'leila.b@test.fr', password_hash('MotDePasseB1', PASSWORD_DEFAULT), 'chauffeur']);

$lieuxA = new LieuxRepository($pdo, $ENT_A);
$lieuxA->save(['id' => $LIEU1, 'nom' => 'Carrefour City Garibaldi', 'adresse' => '12 Rue Garibaldi, 69007 Lyon', 'lat' => 45.7480, 'lng' => 4.8480, 'type' => 'magasin', 'enseigne' => 'carrefour-city', 'creneau_debut' => '07:00:00', 'creneau_fin' => '10:00:00']);
$lieuxA->save(['id' => $LIEU2, 'nom' => 'Franprix Pont', 'adresse' => '3 Quai, 69009 Lyon', 'lat' => 45.7620, 'lng' => 4.8100, 'type' => 'boutique']);
$typesA = new TourneesTypesRepository($pdo, $ENT_A);
$typesA->create($TYPE1, 'Tournée 1');
$typesA->replaceLieux($TYPE1, [['id' => $LIEU1], ['id' => $LIEU2]]);
$affectationsA = new AffectationsRepository($pdo, $ENT_A);
$AFF_ID = $affectationsA->upsert(date('Y-m-d'), $TYPE1, $KARIM, '05:00:00');

$buildService = static function (string $entrepriseId) use ($pdo): SyncService {
    return new SyncService(
        $pdo,
        $entrepriseId,
        new PrimeLogistics\Repositories\EvenementsRepository($pdo, $entrepriseId),
        new TourneesRepository($pdo, $entrepriseId),
        new ArretsRepository($pdo, $entrepriseId),
        new PrimeLogistics\Repositories\PausesRepository($pdo, $entrepriseId),
        new AffectationsRepository($pdo, $entrepriseId),
        new LieuxRepository($pdo, $entrepriseId),
        new DureesApprises($pdo, new LieuxRepository($pdo, $entrepriseId), $entrepriseId)
    );
};

$service = $buildService($ENT_A);
$at = static fn (string $h): string => date('Y-m-d') . 'T' . $h . ':00+01:00';

/** Identifiants d'arrêt et de pause déterministes, uniques par tournée (UUID de 36 caractères). */
$stopId = static fn (string $tourId, int $n): string
    => substr($tourId, 0, 8) . '-' . str_repeat((string) $n, 4) . '-4111-8111-' . substr(md5($tourId . 's' . $n), 0, 12);
$pauseId = static fn (string $tourId): string
    => substr($tourId, 0, 8) . '-bbbb-4111-8111-' . substr(md5($tourId . 'pause'), 0, 12);

/** Lot d'événements d'une tournée complète hors ligne. */
$lotComplet = static function (string $tourId) use ($at, $stopId, $pauseId): array {
    $s1 = $stopId($tourId, 1);
    $s2 = $stopId($tourId, 2);

    return [
        ['id' => Repository::uuid(), 'type' => 'depart', 'tourId' => $tourId, 'at' => $at('05:02')],
        ['id' => Repository::uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => $s1, 'at' => $at('05:20'), 'lat' => 45.7480, 'lng' => 4.8480, 'data' => ['position' => 0, 'lieu' => ['id' => 'dddddddd-dddd-4ddd-8ddd-dddddddddddd']]],
        ['id' => Repository::uuid(), 'type' => 'fin_sur_place', 'tourId' => $tourId, 'stopId' => $s1, 'at' => $at('05:40'), 'lat' => 45.7480, 'lng' => 4.8481, 'data' => ['duree_s' => 1200]],
        ['id' => Repository::uuid(), 'type' => 'pause', 'tourId' => $tourId, 'at' => $at('11:00'), 'data' => ['pause_id' => $pauseId($tourId), 'motif' => 'dejeuner']],
        ['id' => Repository::uuid(), 'type' => 'reprise', 'tourId' => $tourId, 'at' => $at('11:30'), 'data' => ['pause_id' => $pauseId($tourId)]],
        ['id' => Repository::uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => $s2, 'at' => $at('12:00'), 'lat' => 45.7620, 'lng' => 4.8100, 'data' => ['position' => 1, 'lieu' => ['id' => 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']]],
        ['id' => Repository::uuid(), 'type' => 'fin_sur_place', 'tourId' => $tourId, 'stopId' => $s2, 'at' => $at('12:10'), 'data' => ['duree_s' => 600]],
        ['id' => Repository::uuid(), 'type' => 'fin_tournee', 'tourId' => $tourId, 'at' => $at('12:25'), 'data' => ['distance_m' => 12400, 'conduite_s' => 5100, 'sur_place_s' => 1800, 'pauses_s' => 1800, 'retour_depot' => false]],
    ];
};

// --- 1. Tournée faite entièrement hors ligne puis envoyée d'un bloc. ---
$lot = $lotComplet($TOUR);
$statutsLot = [];
foreach ($lot as $event) {
    $statutsLot[] = $service->process($event, $KARIM);
}
$check('tournée hors ligne : chaque événement accepté',
    !in_array('refuse', $statutsLot, true) && !in_array('doublon', $statutsLot, true), implode(',', $statutsLot));

$tourneesA = new TourneesRepository($pdo, $ENT_A);
$arretsA = new ArretsRepository($pdo, $ENT_A);
$pausesA = new PrimeLogistics\Repositories\PausesRepository($pdo, $ENT_A);
$tour = $tourneesA->find($TOUR);
$check('tournée reconstruite : départ et fin réels',
    $tour !== null && $tour['depart_reel'] !== null && $tour['fin_reelle'] !== null
    && (int) $tour['distance_m'] === 12400 && (int) $tour['conduite_s'] === 5100);
$check('affectation passée à « terminee »', $affectationsA->find($AFF_ID)['statut'] === 'terminee');
$arret1 = $arretsA->find($TOUR, $stopId($TOUR, 1));
$arret2 = $arretsA->find($TOUR, $stopId($TOUR, 2));
$check('arrêts reconstruits avec heures et statut',
    $arret1 !== null && $arret1['statut'] === 'fait' && $arret1['arrivee_reelle'] !== null && $arret1['fin_sur_place'] !== null
    && $arret2 !== null && $arret2['statut'] === 'fait' && $arret1['arrivee_lat'] !== null && $arret1['fin_lat'] !== null);
$pause = $pausesA->find($TOUR, $pauseId($TOUR));
$check('pause reconstruite avec durée', $pause !== null && (int) $pause['duree_s'] === 1800);

// --- 2. Idempotence : le même lot envoyé deux fois est ignoré. ---
$round2 = [];
foreach ($lot as $event) {
    $round2[] = $service->process($event, $KARIM);
}
$check('même lot renvoyé : tous les événements accusés en doublon',
    count(array_unique($round2)) === 1 && $round2[0] === 'doublon', implode(',', $round2));
$count = $pdo->prepare('SELECT COUNT(*) FROM evenements WHERE entreprise_id = ?');
$count->execute([$ENT_A]);
$check('aucun doublon en base', (int) $count->fetchColumn() === count($lot));
$arret1b = $arretsA->find($TOUR, $stopId($TOUR, 1));
$check('état inchangé après rejeu', $arret1b !== null && $arret1 !== null && $arret1b['arrivee_reelle'] === $arret1['arrivee_reelle']);

// --- 3. Événements dans le désordre. ---
$TOUR2 = 'aaaa7777-7777-4777-8777-777777777777';
$desordre = array_reverse($lotComplet($TOUR2));
$statuts = [];
foreach ($desordre as $event) {
    $statuts[] = $service->process($event, $KARIM);
}
$check('événements en désordre : tous acceptés', !in_array('refuse', $statuts, true), implode(',', $statuts));
$tour2 = $tourneesA->find($TOUR2);
$arret21 = $arretsA->find($TOUR2, $stopId($TOUR2, 1));
$pause2 = $pausesA->find($TOUR2, $pauseId($TOUR2));
$check('désordre : état final cohérent',
    $tour2 !== null && $tour2['depart_reel'] !== null && $tour2['fin_reelle'] !== null
    && $arret21 !== null && $arret21['statut'] === 'fait' && $arret21['fin_sur_place'] !== null
    && $pause2 !== null && (int) $pause2['duree_s'] === 1800);

// --- 4. Durée apprise : médiane des 10 derniers passages à partir de 3. ---
// Lieu dédié : LIEU1 a déjà des passages venant des sections 1 et 3.
$LIEU3 = 'dddd3333-3333-4333-8333-333333333333';
$lieuxA->save(['id' => $LIEU3, 'nom' => 'Intermarché Jean Macé', 'adresse' => '5 Place Jean Macé, 69007 Lyon', 'lat' => 45.7450, 'lng' => 4.8420, 'type' => 'magasin']);
for ($i = 0; $i < 3; $i++) {
    $tourId = 'aaaa4' . (string) $i . '00-0000-4000-8000-00000000000' . (string) $i;
    $service->process(['id' => Repository::uuid(), 'type' => 'depart', 'tourId' => $tourId, 'at' => $at('06:00')], $KARIM);
    $service->process(['id' => Repository::uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => 'aaaa5' . (string) $i . '00-0000-4000-8000-00000000000' . (string) $i, 'at' => $at('06:10'), 'data' => ['position' => 0, 'lieu' => ['id' => $LIEU3]]], $KARIM);
    $service->process(['id' => Repository::uuid(), 'type' => 'fin_sur_place', 'tourId' => $tourId, 'stopId' => 'aaaa5' . (string) $i . '00-0000-4000-8000-00000000000' . (string) $i, 'at' => $at('06:' . (20 + $i * 10 < 60 ? 20 + $i * 10 : 20)), 'data' => ['duree_s' => [1200, 1200, 1800][$i]]], $KARIM);
}
$lieu3 = $lieuxA->find($LIEU3);
$check('durée apprise = médiane (3 passages)', (int) $lieu3['duree_apprise_min'] === 20 && (int) $lieu3['nb_passages'] === 3,
    'duree=' . (string) $lieu3['duree_apprise_min'] . ' nb=' . (string) $lieu3['nb_passages']);
// 2 passages seulement : pas d'apprentissage.
$LIEU2_ETAT = $lieuxA->find($LIEU2);
$check('lieu avec moins de 3 passages : pas de durée apprise', $LIEU2_ETAT['duree_apprise_min'] === null
    || $LIEU2_ETAT['duree_apprise_min'] === '0', (string) $LIEU2_ETAT['duree_apprise_min']);

// --- 5. Rapprochement à 50 m : pas de doublon de lieu. ---
$rapproche = $lieuxA->findProche(45.74805, 4.84805, 'Carrefour City Garibaldi');
$check('rapprochement 50 m', $rapproche !== null && (string) $rapproche['id'] === $LIEU1);
$service->process(['id' => Repository::uuid(), 'type' => 'arrivee', 'tourId' => $TOUR, 'stopId' => 'aaaa6666-6666-4666-8666-666666666666', 'at' => $at('14:00'), 'lat' => 45.74801, 'lng' => 4.84802, 'data' => ['position' => 5, 'lieu' => ['nom' => 'Carrefour City Garibaldi', 'lat' => 45.74802, 'lng' => 4.84803]]], $KARIM);
$nbLieux = $pdo->prepare('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ?');
$nbLieux->execute([$ENT_A]);
$check('arrivée sans id de lieu : lieu existant réutilisé, pas de doublon', (int) $nbLieux->fetchColumn() === 3);

// --- 6. Affectation passée jamais démarrée → non_faite. ---
$AFF_HIER = $affectationsA->upsert(date('Y-m-d', strtotime('-1 day')), $TYPE1, $KARIM, '05:00:00');
$affectationsA->setStatut($AFF_HIER, 'prevue');
$affectationsA->marquerNonFaites(date('Y-m-d'));
$check('affectation passée jamais démarrée → non_faite', $affectationsA->find($AFF_HIER)['statut'] === 'non_faite');

// --- 6 bis. Un chauffeur ne peut pas écrire dans la tournée d'un autre. ---
$intrus = $service->process(['id' => Repository::uuid(), 'type' => 'echec', 'tourId' => $TOUR, 'stopId' => $stopId($TOUR, 2), 'at' => $at('15:00'), 'data' => ['motif' => 'Absent']], $SAMI);
$arret2c = $arretsA->find($TOUR, $stopId($TOUR, 2));
$check('tournée d\'un autre chauffeur : événement refusé, arrêt inchangé',
    $intrus === 'refuse' && $arret2c !== null && $arret2c['statut'] === 'fait', $intrus);

// --- 7. Isolation entre deux entreprises. ---
$lieuxB = new LieuxRepository($pdo, $ENT_B);
$check('isolation : B ne voit aucun lieu de A', $lieuxB->list() === []);
$typesB = new TourneesTypesRepository($pdo, $ENT_B);
$check('isolation : tournée type de A invisible pour B', $typesB->find($TYPE1) === null);
$tourneesB = new TourneesRepository($pdo, $ENT_B);
$check('isolation : tournée de A invisible pour B', $tourneesB->find($TOUR) === null);

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
