<?php
declare(strict_types=1);

/**
 * Données de MESURE (v1.5-perf) : complète la base de test créée par `home-fixture.php setup`.
 *
 * Usage : php tests/support/perf-fixture.php setup [--url=http://127.0.0.1:8021]
 *         php tests/support/perf-fixture.php cleanup
 *
 * Prérequis : `php tests/support/home-fixture.php setup` fait, et un serveur de test lancé sur --url
 * (PRIME_LOGISTICS_CONFIG = la configuration temporaire de home-fixture ; jamais config/config.php).
 *
 * Crée (base de TEST uniquement, identifiants fictifs) :
 *  - un préparateur (prep@test.fr) et un second chauffeur (sophie@test.fr) ;
 *  - « Tournée 3 » (magasin Garibaldi, magasin Bellecour, boutique Part-Dieu) en cours, pour Sophie ;
 *  - arrêt 1 livré (étapes A à D validées, 6 photos 1600 × 1200 + 3 photos de chargement + signature) ;
 *  - arrêt 2 arrivé, livraison ouverte sur l'étape B (A validée) : sert à ouvrir la feuille sans caméra ;
 *  - une préparation faite (lignes de produits) et une tournée préparable demain pour Sophie.
 * L'activité « produits frais » est choisie par l'API (comme l'admin le ferait) : protocoles par défaut.
 * Les images sont générées (aucune vraie donnée) et passent par medias.upload (miniatures 360 px créées à l'envoi).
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
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], (int) $db['port'], $db['name']), (string) $db['user'], (string) $db['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);

$ENT = '11111111-1111-4111-8111-111111111111';
$PREP = '88888888-8888-4888-8888-888888888801';
$SOPHIE = '88888888-8888-4888-8888-888888888802';
$DISPATCH = '88888888-8888-4888-8888-888888888807';
$TYPE3 = '88888888-8888-4888-8888-888888888803';
$AFF_AUJ = '88888888-8888-4888-8888-888888888804';
$AFF_DEMAIN = '88888888-8888-4888-8888-888888888805';
$TOURNEE = '88888888-8888-4888-8888-888888888806';
$ARRETS = ['88888888-8888-4888-8888-888888888811', '88888888-8888-4888-8888-888888888812', '88888888-8888-4888-8888-888888888813'];
$PREP_ID = '88888888-8888-4888-8888-888888888821';
$LIEUX = ['66666661-6666-4661-8661-666666666661', '66666662-6666-4662-8662-666666666662', '66666663-6666-4663-8663-666666666663'];
$racineMedias = $racine . '/storage/medias/' . $ENT;

if ($mode === 'cleanup') {
    foreach (['medias' => 'entreprise_id', 'livraisons' => 'entreprise_id', 'chargements' => 'entreprise_id', 'preparations' => 'entreprise_id', 'produits' => 'entreprise_id'] as $t => $col) {
        $pdo->prepare("DELETE FROM `{$t}` WHERE {$col} = ?")->execute([$ENT]);
    }
    $pdo->prepare('DELETE FROM tournees WHERE id = ?')->execute([$TOURNEE]);
    $pdo->prepare('DELETE FROM affectations WHERE id IN (?, ?)')->execute([$AFF_AUJ, $AFF_DEMAIN]);
    $pdo->prepare('DELETE FROM tournees_types WHERE id = ?')->execute([$TYPE3]);
    $pdo->prepare('DELETE FROM utilisateurs WHERE id IN (?, ?, ?)')->execute([$PREP, $SOPHIE, $DISPATCH]);
    $nettoyer = static function (string $d) use (&$nettoyer): void {
        if (!is_dir($d)) {
            return;
        }
        foreach (scandir($d) ?: [] as $e) {
            if ($e !== '.' && $e !== '..') {
                $p = $d . '/' . $e;
                is_dir($p) ? $nettoyer($p) : @unlink($p);
            }
        }
        @rmdir($d);
    };
    $nettoyer($racineMedias);
    echo json_encode(['ok' => true, 'action' => 'cleanup']) . PHP_EOL;
    exit(0);
}
if ($mode !== 'setup') {
    fwrite(STDERR, "Usage : php perf-fixture.php setup|cleanup\n");
    exit(1);
}

$today = (new DateTimeImmutable('now', new DateTimeZone('Europe/Paris')))->format('Y-m-d');
$demain = (new DateTimeImmutable('now', new DateTimeZone('Europe/Paris')))->modify('+1 day')->format('Y-m-d');
$origine = $url;

// ------------------------------------------------------------------ helpers HTTP
$appel = static function (string $action, ?array $corps, ?array $session, ?CURLFile $fichier = null, array $champs = []) use ($url, $origine): array {
    $entetes = ['X-Requested-With: PrimeLogistics', 'Origin: ' . $origine];
    if ($session !== null) {
        $entetes[] = 'Cookie: pl_session=' . $session['cookie'];
        $entetes[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $cookie = null;
    $ch = curl_init($url . '/api/?action=' . $action);
    if ($fichier !== null) {
        $donnees = $champs + ['fichier' => $fichier];
    } else {
        $entetes[] = 'Content-Type: application/json';
        $donnees = json_encode($corps ?? [], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $donnees, CURLOPT_TIMEOUT => 30,
        CURLOPT_HTTPHEADER => $entetes,
        CURLOPT_HEADERFUNCTION => static function ($c, $ligne) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($ligne), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($ligne);
        },
    ]);
    $brut = curl_exec($ch);
    $statut = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $json = is_string($brut) ? json_decode($brut, true) : null;

    return ['status' => $statut, 'body' => is_array($json) ? $json : [], 'raw' => (string) $brut, 'cookie' => $cookie];
};
$connecter = static function (string $email, string $mdp) use ($appel): array {
    $r = $appel('auth.login', ['email' => $email, 'password' => $mdp], null);
    if ($r['status'] !== 200 || $r['cookie'] === null) {
        fwrite(STDERR, "Connexion refusée pour {$email} (HTTP {$r['status']}) : serveur de test lancé ?\n");
        exit(1);
    }

    return ['cookie' => (string) $r['cookie'], 'csrf' => (string) ($r['body']['data']['csrf'] ?? '')];
};
$ok = static function (array $r, string $quoi): void {
    if ($r['status'] !== 200) {
        fwrite(STDERR, "ÉCHEC {$quoi} : HTTP {$r['status']} {$r['raw']}\n");
        exit(1);
    }
};
$uuid = static fn (): string => sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x', random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));

// ------------------------------------------------------------------ images de test (générées)
$tmp = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'perf-fixture-' . uniqid();
mkdir($tmp);
$photo = static function (int $graine) use ($tmp): string {
    // Photo générée : formes lisses + grain fin (poids de JPEG réaliste, rendu stable à la réduction).
    mt_srand($graine);
    $img = imagecreatetruecolor(1600, 1200);
    $r0 = 40 + $graine % 120;
    $g0 = 90 + ($graine * 7) % 100;
    $b0 = 120 + ($graine * 13) % 100;
    for ($y = 0; $y < 1200; $y += 4) {
        imagefilledrectangle($img, 0, $y, 1599, $y + 3, (int) imagecolorallocate($img, $r0 + (int) ($y / 12), $g0, $b0 - (int) ($y / 14)));
    }
    for ($i = 0; $i < 14; $i++) {
        imagefilledellipse($img, mt_rand(100, 1500), mt_rand(100, 1100), mt_rand(150, 600), mt_rand(120, 420), (int) imagecolorallocate($img, mt_rand(30, 230), mt_rand(30, 230), mt_rand(30, 230)));
    }
    $grain = imagecreatetruecolor(1600, 1200);
    for ($y = 0; $y < 1200; $y++) {
        for ($x = 0; $x < 1600; $x++) {
            $n = mt_rand(0, 30) - 15;
            $c = imagecolorat($img, $x, $y);
            $r = max(0, min(255, (($c >> 16) & 255) + $n));
            $g = max(0, min(255, (($c >> 8) & 255) + $n));
            $b = max(0, min(255, ($c & 255) + $n));
            imagesetpixel($grain, $x, $y, ($r << 16) | ($g << 8) | $b);
        }
    }
    $f = $tmp . '/photo-' . $graine . '.jpg';
    imagejpeg($grain, $f, 85);

    return $f;
};
$signature = static function () use ($tmp): string {
    $img = imagecreatetruecolor(600, 220);
    imagefill($img, 0, 0, (int) imagecolorallocate($img, 255, 255, 255));
    $encre = (int) imagecolorallocate($img, 20, 30, 120);
    imagesetthickness($img, 4);
    for ($x = 20; $x < 560; $x += 18) {
        imageline($img, $x, 110 + (int) (sin($x / 25) * 60), $x + 18, 110 + (int) (sin(($x + 18) / 25) * 60), $encre);
    }
    $f = $tmp . '/signature.png';
    imagepng($img, $f);

    return $f;
};

// ------------------------------------------------------------------ comptes, tournée type, affectations
$pdo->prepare('DELETE FROM utilisateurs WHERE id IN (?, ?, ?)')->execute([$PREP, $SOPHIE, $DISPATCH]);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$insUser->execute([$PREP, $ENT, 'Lucie P.', 'prep@test.fr', password_hash('MotDePassePrep4', PASSWORD_DEFAULT), 'preparateur']);
$insUser->execute([$SOPHIE, $ENT, 'Sophie D.', 'sophie@test.fr', password_hash('MotDePasseSophie3', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$DISPATCH, $ENT, 'Denis R.', 'dispatch@test.fr', password_hash('MotDePasseDispatch5', PASSWORD_DEFAULT), 'dispatcher']);

$pdo->prepare('DELETE FROM tournees_types WHERE id = ?')->execute([$TYPE3]);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TYPE3, $ENT, 'Tournée 3']);
$insLien = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
foreach ($LIEUX as $i => $lieu) {
    $insLien->execute([$TYPE3, $lieu, $i + 1]);
}
$pdo->prepare('DELETE FROM affectations WHERE id IN (?, ?)')->execute([$AFF_AUJ, $AFF_DEMAIN]);
$insAff = $pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)');
$insAff->execute([$AFF_AUJ, $ENT, $today, $TYPE3, $SOPHIE, '04:30:00']);
$insAff->execute([$AFF_DEMAIN, $ENT, $demain, $TYPE3, $SOPHIE, '04:30:00']);

// Tournée de Sophie : démarrée, arrêt 1 livré, arrêt 2 arrivé (livraison ouverte), arrêt 3 prévu.
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, statut, date, depart_prevu, depart_reel) VALUES (?, ?, ?, ?, ?, 'Tournée 3', 'en_cours', ?, '04:30:00', ?)")
    ->execute([$TOURNEE, $ENT, $SOPHIE, $AFF_AUJ, $TYPE3, $today, $today . ' 04:31:00']);
$insArret = $pdo->prepare('INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut, arrivee_reelle, fin_sur_place, duree_s) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
$infosLieux = $pdo->query("SELECT id, nom, adresse FROM lieux WHERE id IN ('" . implode("','", $LIEUX) . "')")->fetchAll(PDO::FETCH_UNIQUE);
foreach ($LIEUX as $i => $lieu) {
    $statut = $i === 0 ? 'fait' : 'prevu';
    $arrivee = $i < 2 ? $today . ($i === 0 ? ' 05:10:00' : ' 05:55:00') : null;
    $fin = $i === 0 ? $today . ' 05:40:00' : null;
    $insArret->execute([$ARRETS[$i], $ENT, $TOURNEE, $lieu, $i, $infosLieux[$lieu]['nom'], $infosLieux[$lieu]['adresse'], $statut, $arrivee, $fin, $i === 0 ? 1800 : null]);
}

// ------------------------------------------------------------------ activité et protocoles (API admin)
$admin = $connecter('admin@test.fr', 'MotDePasseAdmin1');
$config = $appel('activite.choisir', ['activite' => 'produits_frais'], $admin);
$ok($config, 'activite.choisir');
$protos = $config['body']['data']['protocoles'];
$protoCh = (string) $protos['chargement']['id'];
$protoMag = (string) $protos['magasin']['id'];

// ------------------------------------------------------------------ chargement + livraisons (API chauffeur)
$sophie = $connecter('sophie@test.fr', 'MotDePasseSophie3');
$iso = static fn (string $hms): string => $today . 'T' . $hms . '+01:00';
$televerser = static function (string $id, string $fichier, string $mime) use ($appel, $sophie, $ok): void {
    $r = $appel('medias.upload', null, $sophie, new CURLFile($fichier, $mime, basename($fichier)), ['id' => $id]);
    $ok($r, 'medias.upload ' . $id);
};

$chargId = $uuid();
$mCh = [$uuid(), $uuid(), $uuid()];
$mediasCh = [
    ['id' => $mCh[0], 'etape' => 'CH', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 3.2, 'pris_le' => $iso('04:40:00')],
    ['id' => $mCh[1], 'etape' => 'CH', 'action' => 'photo_cagettes', 'type' => 'photo', 'pris_le' => $iso('04:41:00')],
    ['id' => $mCh[2], 'etape' => 'CH', 'action' => 'photo_plaque', 'type' => 'photo', 'pris_le' => $iso('04:42:00')],
];
$ok($appel('chargement.enregistrer', [
    'id' => $chargId, 'tournee_id' => $TOURNEE, 'protocole_id' => $protoCh, 'debut' => $iso('04:35:00'), 'fin' => $iso('04:50:00'),
    'statut' => 'valide', 'cagettes' => [$ARRETS[0] => 4, $ARRETS[1] => 3, $ARRETS[2] => 2], 'medias' => $mediasCh,
], $sophie), 'chargement.enregistrer');
foreach ($mCh as $i => $id) {
    $televerser($id, $photo(100 + $i), 'image/jpeg');
}

// Arrêt 1 : livraison complète A→D (6 photos + signature), verrouillée.
$liv1 = $uuid();
[$a1, $b1, $b2, $b3, $b4, $c1, $d1] = [$uuid(), $uuid(), $uuid(), $uuid(), $uuid(), $uuid(), $uuid()];
$medias1 = [
    ['id' => $a1, 'etape' => 'A', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 2.8, 'pris_le' => $iso('05:10:00')],
    ['id' => $b1, 'etape' => 'B', 'action' => 'photo_temp_vitrine', 'type' => 'photo', 'temperature' => 4.1, 'pris_le' => $iso('05:15:00')],
    ['id' => $b2, 'etape' => 'B', 'action' => 'photo_vitrine_avant', 'type' => 'photo', 'pris_le' => $iso('05:16:00')],
    ['id' => $b3, 'etape' => 'B', 'action' => 'photo_vitrine_apres_retrait', 'type' => 'photo', 'pris_le' => $iso('05:20:00')],
    ['id' => $b4, 'etape' => 'B', 'action' => 'photo_cagette_perimes', 'type' => 'photo', 'pris_le' => $iso('05:21:00')],
    ['id' => $c1, 'etape' => 'C', 'action' => 'photo_rayon', 'type' => 'photo', 'pris_le' => $iso('05:30:00')],
    ['id' => $d1, 'etape' => 'D', 'action' => 'signature', 'type' => 'signature', 'pris_le' => $iso('05:38:00')],
];
$ok($appel('livraison.enregistrer', [
    'id' => $liv1, 'arret_id' => $ARRETS[0], 'protocole_id' => $protoMag, 'statut' => 'en_cours', 'etape_courante' => 'D',
    'etapes_validees' => ['A', 'B', 'C'], 'ouverte_le' => $iso('05:10:00'), 'responsable_nom' => 'Mme Martin',
    'reponses' => [
        'A' => ['photo_temp_camion' => ['media_id' => $a1, 'temperature' => 2.8]],
        'B' => [
            'photo_temp_vitrine' => ['media_id' => $b1, 'temperature' => 4.1], 'photo_vitrine_avant' => ['media_id' => $b2],
            'photo_vitrine_apres_retrait' => ['media_id' => $b3], 'photo_cagette_perimes' => ['media_id' => $b4],
            'saisie_perimes' => ['aucun' => false],
        ],
        'C' => ['photo_rayon' => ['media_id' => $c1]],
        'D' => ['responsable' => ['texte' => 'Mme Martin'], 'signature' => ['media_id' => $d1]],
    ],
    'lignes' => [
        ['type' => 'perime', 'libelle' => 'Yaourt nature x4', 'qte_initiale' => null, 'qte_finale' => 3, 'source' => 'ajout'],
        ['type' => 'perime', 'libelle' => 'Salade composée', 'qte_initiale' => null, 'qte_finale' => 2, 'source' => 'ajout'],
        ['type' => 'bl', 'libelle' => 'Salade César', 'qte_initiale' => 5, 'qte_finale' => 5, 'source' => 'preparation'],
        ['type' => 'bl', 'libelle' => 'Jambon blanc 4 tr.', 'qte_initiale' => 8, 'qte_finale' => 6, 'motif' => 'Produit manquant', 'source' => 'preparation'],
        ['type' => 'bl', 'libelle' => 'Houmous 200 g', 'qte_initiale' => 4, 'qte_finale' => 4, 'source' => 'preparation'],
    ],
    'medias' => $medias1,
], $sophie), 'livraison.enregistrer 1');
foreach ([$a1, $b1, $b2, $b3, $b4, $c1] as $i => $id) {
    $televerser($id, $photo(200 + $i), 'image/jpeg');
}
$televerser($d1, $signature(), 'image/png');
$ok($appel('livraison.verrouiller', ['id' => $liv1], $sophie), 'livraison.verrouiller 1');

// Arrêt 2 : arrivé, livraison ouverte sur l'étape B (A validée) — la feuille s'ouvre sur B sans caméra.
$liv2 = $uuid();
$a2 = $uuid();
$ok($appel('livraison.enregistrer', [
    'id' => $liv2, 'arret_id' => $ARRETS[1], 'protocole_id' => $protoMag, 'statut' => 'en_cours', 'etape_courante' => 'B',
    'etapes_validees' => ['A'], 'ouverte_le' => $iso('05:55:00'),
    'reponses' => ['A' => ['photo_temp_camion' => ['media_id' => $a2, 'temperature' => 3.0]]],
    'medias' => [['id' => $a2, 'etape' => 'A', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 3.0, 'pris_le' => $iso('05:55:00')]],
], $sophie), 'livraison.enregistrer 2');
$televerser($a2, $photo(300), 'image/jpeg');

// ------------------------------------------------------------------ préparation (produits, lignes, tournée préparable demain)
$produits = [['3017620422003', 'Salade César'], ['3256540000123', 'Jambon blanc 4 tr.'], ['3560070000456', 'Houmous 200 g'], ['3033710000789', 'Yaourt nature x4']];
$insProd = $pdo->prepare('INSERT IGNORE INTO produits (id, entreprise_id, code_barres, libelle, categorie) VALUES (?, ?, ?, ?, ?)');
foreach ($produits as [$code, $nom]) {
    $insProd->execute([$uuid(), $ENT, $code, $nom, 'Frais']);
}
$pdo->prepare("INSERT INTO preparations (id, entreprise_id, tournee_id, affectation_id, lieu_id, date, statut, cagettes, prepare_par, prepare_le) VALUES (?, ?, NULL, ?, ?, ?, 'prepare', 4, ?, ?)")
    ->execute([$PREP_ID, $ENT, $AFF_DEMAIN, $LIEUX[0], $demain, $PREP, $today . ' 16:00:00']);
$insLigne = $pdo->prepare('INSERT INTO preparation_lignes (id, preparation_id, produit_id, code_barres, libelle, quantite, position) VALUES (?, ?, NULL, ?, ?, ?, ?)');
foreach ($produits as $i => [$code, $nom]) {
    $insLigne->execute([$uuid(), $PREP_ID, $code, $nom, 3 + $i, $i]);
}

// Horodatages fixes : les captures « avant / après » restent identiques d'une exécution à l'autre.
$pdo->prepare("UPDATE livraisons SET verrouille_le = ?, maj_le = ? WHERE entreprise_id = ? AND statut = 'verrouillee'")->execute([$today . ' 05:40:00', $today . ' 05:40:00', $ENT]);
$pdo->prepare('UPDATE chargements SET maj_le = ? WHERE entreprise_id = ?')->execute([$today . ' 04:50:00', $ENT]);
$pdo->prepare('UPDATE medias SET recu_le = pris_le WHERE entreprise_id = ?')->execute([$ENT]);

foreach (glob($tmp . '/*') ?: [] as $f) {
    @unlink($f);
}
@rmdir($tmp);
$nb = (int) $pdo->query("SELECT COUNT(*) FROM medias WHERE entreprise_id = '{$ENT}'")->fetchColumn();
echo json_encode([
    'ok' => true, 'photos_et_signature' => $nb, 'tournee' => $TOURNEE,
    'arret_livre' => $ARRETS[0], 'arret_etape_b' => $ARRETS[1], 'arret_prevu' => $ARRETS[2],
    'preparateur' => ['email' => 'prep@test.fr', 'password' => 'MotDePassePrep4'],
    'dispatcher' => ['email' => 'dispatch@test.fr', 'password' => 'MotDePasseDispatch5'],
    'chauffeur2' => ['email' => 'sophie@test.fr', 'password' => 'MotDePasseSophie3'],
]) . PHP_EOL;
