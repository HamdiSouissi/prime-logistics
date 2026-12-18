<?php
declare(strict_types=1);

/**
 * Jeu de données VOLUMINEUX pour le test de charge local (v1.5-perf), base de TEST uniquement.
 *
 * Usage : php tests/support/charge-fixture.php setup [--url=http://127.0.0.1:8021]
 *         php tests/support/charge-fixture.php cleanup
 *
 * Prérequis : `php tests/support/home-fixture.php setup` fait + un serveur lancé sur --url avec
 * PRIME_LOGISTICS_CONFIG = la configuration temporaire de home-fixture (jamais config/config.php) ;
 * le serveur sert seulement à choisir l'activité (protocoles), comme l'admin le ferait.
 *
 * Crée (données fictives, comptes @charge.test, mot de passe de test ChargeTest1x) :
 *  - 30 chauffeurs, 2 admins + 3 dispatchers, 150 lieux « CHG … », 12 tournées types de 11 lieux ;
 *  - 280 tournées terminées sur 30 jours (~3 000 arrêts, ~2 % d'échecs) avec durées ;
 *  - aujourd'hui : 20 tournées « en cours » (1 à 2 arrêts livrés) + 10 affectations prévues non démarrées ;
 *  - 120 livraisons verrouillées, 3 photos chacune (360 petites images générées, storage/medias/<entreprise>/charge/).
 * Le nettoyage ne retire que ces données (le reste de la base de test est supprimé par home-fixture cleanup).
 */
$mode = $argv[1] ?? '';
$url = 'http://127.0.0.1:8021';
foreach (array_slice($argv, 2) as $a) {
    if (str_starts_with($a, '--url=')) {
        $url = rtrim(substr($a, 6), '/');
    }
}
$racine = dirname(__DIR__, 2);
$configTemp = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-logistics-home-config.php';
if (!is_file($configTemp)) {
    fwrite(STDERR, "Configuration de test absente : lancer d'abord php tests/support/home-fixture.php setup\n");
    exit(1);
}
$cfg = require $configTemp;
$db = $cfg['db'];
if (!str_ends_with((string) $db['name'], '_test')) {
    fwrite(STDERR, "Refus : la base n'est pas une base de test.\n");
    exit(1);
}
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], (int) $db['port'], $db['name']), (string) $db['user'], (string) $db['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);

$ENT = '11111111-1111-4111-8111-111111111111';
$dossierMedias = $racine . '/storage/medias/' . $ENT . '/charge';
const MDP = 'ChargeTest1x';

$supprimerDossier = static function (string $d): void {
    if (!is_dir($d)) {
        return;
    }
    foreach (glob($d . '/*') ?: [] as $f) {
        @unlink($f);
    }
    @rmdir($d);
};

if ($mode === 'cleanup') {
    $comptes = "(SELECT id FROM utilisateurs WHERE entreprise_id = '{$ENT}' AND email LIKE '%@charge.test')";
    $pdo->exec("DELETE FROM medias WHERE entreprise_id = '{$ENT}' AND chemin LIKE '%/charge/%'");
    $pdo->exec("DELETE FROM evenements WHERE utilisateur_id IN {$comptes}");
    $pdo->exec("DELETE FROM tournees WHERE chauffeur_id IN {$comptes}"); // arrêts, livraisons : en cascade
    $pdo->exec("DELETE FROM affectations WHERE chauffeur_id IN {$comptes}");
    $pdo->exec("DELETE FROM tournees_types WHERE entreprise_id = '{$ENT}' AND nom LIKE 'CHG %'");
    $pdo->exec("DELETE FROM lieux WHERE entreprise_id = '{$ENT}' AND nom LIKE 'CHG %'");
    $pdo->exec("DELETE FROM utilisateurs WHERE entreprise_id = '{$ENT}' AND email LIKE '%@charge.test'");
    $supprimerDossier($dossierMedias);
    // Miniatures éventuelles (générées à la demande à côté des originaux).
    echo json_encode(['ok' => true, 'action' => 'cleanup']) . PHP_EOL;
    exit(0);
}
if ($mode !== 'setup') {
    fwrite(STDERR, "Usage : php charge-fixture.php setup|cleanup\n");
    exit(1);
}
if ((int) $pdo->query("SELECT COUNT(*) FROM utilisateurs WHERE email LIKE '%@charge.test'")->fetchColumn() > 0) {
    fwrite(STDERR, "Jeu de charge déjà présent : lancer cleanup d'abord.\n");
    exit(1);
}

mt_srand(15042); // données reproductibles
$uuid = static function (): string {
    $h = bin2hex(random_bytes(16));

    return sprintf('%s-%s-4%s-8%s-%s', substr($h, 0, 8), substr($h, 8, 4), substr($h, 13, 3), substr($h, 17, 3), substr($h, 20, 12));
};
$tz = new DateTimeZone('Europe/Paris');
$aujourdhui = new DateTimeImmutable('today', $tz);
$hash = password_hash(MDP, PASSWORD_DEFAULT);

$pdo->beginTransaction();

// ------------------------------------------------------------ comptes
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$chauffeurs = [];
for ($i = 1; $i <= 30; $i++) {
    $id = $uuid();
    $chauffeurs[] = $id;
    $insUser->execute([$id, $ENT, sprintf('Chauffeur Charge %02d', $i), sprintf('chauffeur%02d@charge.test', $i), $hash, 'chauffeur']);
}
for ($i = 1; $i <= 5; $i++) {
    $insUser->execute([$uuid(), $ENT, sprintf('Bureau Charge %d', $i), sprintf('bureau%d@charge.test', $i), $hash, $i <= 2 ? 'admin' : 'dispatcher']);
}

// ------------------------------------------------------------ lieux et tournées types
$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, enseigne) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$lieux = [];
$enseignes = ['carrefour-city', 'franprix', 'monoprix', 'intermarche', 'g20', 'auchan'];
for ($i = 1; $i <= 150; $i++) {
    $id = $uuid();
    $boutique = $i % 10 === 0;
    $lieux[] = $id;
    $insLieu->execute([$id, $ENT, sprintf('CHG Lieu %03d', $i), sprintf('%d Rue Fictive, 6900%d Lyon', $i, $i % 9 + 1),
        45.70 + mt_rand(0, 9000) / 100000, 4.78 + mt_rand(0, 12000) / 100000, $boutique ? 'boutique' : 'magasin', $boutique ? null : $enseignes[$i % 6]]);
}
$insType = $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)');
$insTL = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
$types = []; // [id => [lieuIds]]
for ($t = 0; $t < 12; $t++) {
    $id = $uuid();
    $insType->execute([$id, $ENT, sprintf('CHG Tournée %02d', $t + 1)]);
    $liste = [];
    for ($j = 0; $j < 11; $j++) {
        $lieu = $lieux[($t * 12 + $j) % 150];
        $liste[] = $lieu;
        $insTL->execute([$id, $lieu, $j + 1]);
    }
    $types[$id] = $liste;
}
$typeIds = array_keys($types);

// ------------------------------------------------------------ historique : 280 tournées sur 30 jours
$insAff = $pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insTour = $pdo->prepare(
    'INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, statut, date, depart_prevu, depart_reel, fin_reelle,
        distance_m, conduite_s, sur_place_s, pauses_s, duree_prevue_s, distance_prevue_m)
     VALUES (?, ?, ?, ?, ?, ?, \'terminee\', ?, \'05:00:00\', ?, ?, ?, ?, ?, 0, ?, ?)'
);
$insArret = $pdo->prepare(
    'INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, lieu_nom, lieu_adresse, position, statut, arrivee_prevue, arrivee_reelle, fin_sur_place, duree_s, retard_min, motif_echec)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
$nomsTypes = $pdo->query("SELECT id, nom FROM tournees_types WHERE nom LIKE 'CHG %'")->fetchAll(PDO::FETCH_KEY_PAIR);
$infosLieux = [];
foreach ($pdo->query("SELECT id, nom, adresse FROM lieux WHERE nom LIKE 'CHG %'")->fetchAll() as $l) {
    $infosLieux[$l['id']] = $l;
}
$fmt = static fn (DateTimeImmutable $d): string => $d->format('Y-m-d H:i:s');
$arretsLivres = []; // pour les livraisons : arret_id
$nbArretsFaits = 0;
$nbTournees = 0;
for ($n = 0; $n < 280; $n++) {
    $jour = 1 + ($n % 30);
    $ronde = intdiv($n, 30);
    $chauffeur = $chauffeurs[($n % 30 + $ronde * 3) % 30];
    $typeId = $typeIds[$n % 12];
    $date = $aujourdhui->modify("-{$jour} days");
    $affId = $uuid();
    $tourId = $uuid();
    $insAff->execute([$affId, $ENT, $date->format('Y-m-d'), $typeId, $chauffeur, '05:00:00', 'terminee']);
    $depart = $date->setTime(5, mt_rand(0, 20), 0);
    $curseur = $depart->modify('+25 minutes');
    $sur = 0;
    $arrets = [];
    foreach ($types[$typeId] as $pos => $lieuId) {
        $duree = mt_rand(300, 1500);
        $echec = mt_rand(1, 100) <= 2;
        $retard = mt_rand(-10, 25);
        $arrivee = $curseur->modify("+{$retard} minutes");
        $fin = $arrivee->modify("+{$duree} seconds");
        $arrets[] = [$uuid(), $lieuId, $pos, $echec, $arrivee, $fin, $duree, $retard, $curseur];
        $sur += $duree;
        $curseur = $fin->modify('+' . mt_rand(15, 40) . ' minutes');
    }
    $fin = $curseur->modify('+20 minutes');
    $conduite = mt_rand(5400, 9000);
    $insTour->execute([$tourId, $ENT, $chauffeur, $affId, $typeId, $nomsTypes[$typeId], $date->format('Y-m-d'), $fmt($depart), $fmt($fin),
        mt_rand(60000, 140000), $conduite, $sur, $conduite + $sur, mt_rand(60000, 140000)]);
    foreach ($arrets as [$arretId, $lieuId, $pos, $echec, $arrivee, $fin2, $duree, $retard, $prevue]) {
        $insArret->execute([$arretId, $ENT, $tourId, $lieuId, $infosLieux[$lieuId]['nom'], $infosLieux[$lieuId]['adresse'], $pos,
            $echec ? 'echec' : 'fait', $fmt($prevue), $fmt($arrivee), $echec ? null : $fmt($fin2), $echec ? null : $duree, $retard,
            $echec ? 'Magasin fermé' : null]);
        if (!$echec) {
            $nbArretsFaits++;
            $arretsLivres[] = $arretId;
        }
    }
    $nbTournees++;
}

// ------------------------------------------------------------ aujourd'hui : 20 en cours + 10 prévues
$insTourJ = $pdo->prepare(
    'INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, statut, date, depart_prevu, depart_reel, duree_prevue_s, distance_prevue_m)
     VALUES (?, ?, ?, ?, ?, ?, \'en_cours\', ?, \'05:00:00\', ?, ?, ?)'
);
$maintenant = new DateTimeImmutable('now', $tz);
$departJour = $maintenant->modify('-90 minutes');
$nbEnCours = 0;
$nbLivresJour = 0;
for ($c = 0; $c < 30; $c++) {
    $chauffeur = $chauffeurs[$c];
    $typeId = $typeIds[$c % 12];
    $affId = $uuid();
    $enCours = $c < 20;
    $insAff->execute([$affId, $ENT, $aujourdhui->format('Y-m-d'), $typeId, $chauffeur, '05:00:00', $enCours ? 'en_cours' : 'prevue']);
    if (!$enCours) {
        continue;
    }
    $tourId = $uuid();
    $insTourJ->execute([$tourId, $ENT, $chauffeur, $affId, $typeId, $nomsTypes[$typeId], $aujourdhui->format('Y-m-d'), $fmt($departJour), 28800, 90000]);
    $livres = 1 + ($c % 2);
    foreach ($types[$typeId] as $pos => $lieuId) {
        $fait = $pos < $livres;
        $arrivee = $departJour->modify('+' . (25 + $pos * 30) . ' minutes');
        $duree = mt_rand(300, 900);
        $insArret->execute([$uuid(), $ENT, $tourId, $lieuId, $infosLieux[$lieuId]['nom'], $infosLieux[$lieuId]['adresse'], $pos,
            $fait ? 'fait' : 'prevu', $fmt($arrivee), $fait ? $fmt($arrivee) : null, $fait ? $fmt($arrivee->modify("+{$duree} seconds")) : null,
            $fait ? $duree : null, $fait ? 0 : null, null]);
        if ($fait) {
            $nbLivresJour++;
        }
    }
    $nbEnCours++;
}
$pdo->commit();

// ------------------------------------------------------------ activité + protocoles (API admin du serveur de test)
$origine = preg_replace('#^(https?://[^/]+).*$#', '$1', $url);
$appel = static function (string $action, array $corps, ?array $session) use ($url, $origine): array {
    $entetes = ['X-Requested-With: PrimeLogistics', 'Origin: ' . $origine, 'Content-Type: application/json'];
    if ($session !== null) {
        $entetes[] = 'Cookie: pl_session=' . $session['cookie'];
        $entetes[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $cookie = null;
    $ch = curl_init($url . '/api/?action=' . $action);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 30, CURLOPT_HTTPHEADER => $entetes,
        CURLOPT_POSTFIELDS => json_encode($corps),
        CURLOPT_HEADERFUNCTION => static function ($c, $l) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($l), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($l);
        }]);
    $brut = curl_exec($ch);
    $statut = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    return ['status' => $statut, 'body' => json_decode((string) $brut, true) ?: [], 'cookie' => $cookie];
};
$r = $appel('auth.login', ['email' => 'admin@test.fr', 'password' => 'MotDePasseAdmin1'], null);
if ($r['status'] !== 200 || $r['cookie'] === null) {
    fwrite(STDERR, "Connexion admin refusée (HTTP {$r['status']}) : serveur de test lancé sur {$url} ?\n");
    exit(1);
}
$admin = ['cookie' => $r['cookie'], 'csrf' => (string) $r['body']['data']['csrf']];
$cfgAct = $appel('activite.choisir', ['activite' => 'produits_frais'], $admin);
if ($cfgAct['status'] !== 200) {
    fwrite(STDERR, "activite.choisir refusé (HTTP {$cfgAct['status']})\n");
    exit(1);
}
$protoId = (string) $cfgAct['body']['data']['protocoles']['magasin']['id'];
$protoVersion = (int) $pdo->query("SELECT version FROM protocoles WHERE id = '{$protoId}'")->fetchColumn();

// ------------------------------------------------------------ livraisons verrouillées + photos générées
@mkdir($dossierMedias, 0750, true);
$modeles = [];
for ($m = 0; $m < 3; $m++) {
    $img = imagecreatetruecolor(640, 480);
    for ($y = 0; $y < 480; $y += 4) {
        $couleur = imagecolorallocate($img, intdiv($y, 2) % 255, (120 + $m * 40) % 255, (200 - intdiv($y, 3)) % 255);
        imagefilledrectangle($img, 0, $y, 640, $y + 3, $couleur);
    }
    imagestring($img, 5, 20, 20, 'PHOTO FICTIVE ' . ($m + 1), imagecolorallocate($img, 255, 255, 255));
    $modeles[$m] = $dossierMedias . "/modele{$m}.bin";
    imagejpeg($img, $modeles[$m], 80);
}
$insLiv = $pdo->prepare(
    'INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le, verrouille_le, responsable_nom)
     VALUES (?, ?, ?, ?, ?, \'verrouillee\', \'D\', ?, ?, ?, ?)'
);
$insMedia = $pdo->prepare(
    'INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, temperature, pris_le, octets, recu_le) VALUES (?, ?, ?, ?, ?, \'photo\', ?, ?, ?, ?, ?)'
);
$actions = [['B', 'photo_vitrine_avant'], ['B', 'photo_vitrine_apres_retrait'], ['C', 'photo_rayon']];
$nbLiv = 0;
$nbPhotos = 0;
$octets = 0;
$pdo->beginTransaction();
$echantillon = array_slice($arretsLivres, 0, 120);
foreach ($echantillon as $arretId) {
    $livId = $uuid();
    $quand = $fmt($maintenant->modify('-' . mt_rand(1, 28) . ' days'));
    $insLiv->execute([$livId, $ENT, $arretId, $protoId, $protoVersion, json_encode(['A', 'B', 'C', 'D']), $quand, $quand, 'Responsable Fictif']);
    $nbLiv++;
    foreach ($actions as $k => [$etape, $action]) {
        $mid = $uuid();
        $rel = $ENT . '/charge/' . $mid . '.jpg';
        copy($modeles[$k], $racine . '/storage/medias/' . $rel);
        $taille = (int) filesize($racine . '/storage/medias/' . $rel);
        $insMedia->execute([$mid, $ENT, $livId, $etape, $action, $rel, null, $quand, $taille, $quand]);
        $nbPhotos++;
        $octets += $taille;
    }
}
$pdo->commit();
foreach ($modeles as $f) {
    @unlink($f);
}

echo json_encode([
    'ok' => true,
    'chauffeurs' => 30, 'bureau' => 5, 'lieux' => 150, 'types' => 12,
    'tournees_historiques' => $nbTournees, 'arrets_livres_historiques' => $nbArretsFaits,
    'tournees_en_cours_aujourdhui' => $nbEnCours, 'arrets_livres_aujourdhui' => $nbLivresJour,
    'affectations_prevues_aujourdhui' => 10,
    'livraisons' => $nbLiv, 'photos' => $nbPhotos, 'photos_octets' => $octets,
    'comptes' => ['chauffeur' => 'chauffeurNN@charge.test (NN 01-30)', 'bureau' => 'bureauN@charge.test (N 1-5 : 1-2 admin, 3-5 dispatcher)', 'motdepasse' => 'ChargeTest1x'],
]) . PHP_EOL;
