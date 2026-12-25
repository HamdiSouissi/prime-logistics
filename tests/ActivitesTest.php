<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lot 2 : socle commun des 8 activités.
 * - Migrations 001..032 sur base vide (x2) et 026..032 sur base 025 remplie (données intactes).
 * - Les 8 types disponibles et contrôle serveur des forfaits/fonctions exigés par chaque type.
 * - Changement d'activité refusé pendant une tournée en cours ; aller-retour conservant réglages & protocoles.
 * - Livraison ouverte figée sur sa définition même après changement des paramètres.
 * - Ancienne fiche conservant les mots de son type après changement d'activité.
 * - Parité moteur PHP / JS (conditions, seuils, étapes obligatoires, extraction des défauts).
 *
 * Exécution : php tests/ActivitesTest.php
 */
require_once __DIR__ . '/support/forfaits-env.php';

use PrimeLogistics\Services\Livraison\Activites;
use PrimeLogistics\Services\Livraison\CodeCollecte;
use PrimeLogistics\Services\Livraison\MoteurProtocole;

// ------------------------------------------------------------------ 1. Migrations
section('1 · Migrations 001→032 (vide x2) et 025→032 (remplie)', static function (): void {
    $configPath = __DIR__ . '/../config/config.php';
    $cfg = require $configPath;
    $dbCfg = $cfg['db'] ?? [];
    $root = new PDO(
        sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $dbCfg['host'] ?? '127.0.0.1', (int) ($dbCfg['port'] ?? 3306)),
        (string) ($dbCfg['user'] ?? 'root'),
        (string) ($dbCfg['password'] ?? ''),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );

    $dbVide = 'prime_logistics_test_mig_vide';
    $db025 = 'prime_logistics_test_mig_025';
    $root->exec("DROP DATABASE IF EXISTS `{$dbVide}`");
    $root->exec("CREATE DATABASE `{$dbVide}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $root->exec("DROP DATABASE IF EXISTS `{$db025}`");
    $root->exec("CREATE DATABASE `{$db025}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

    try {
        $cmdVide = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(RACINE . '/scripts/migrate.php') . ' --name=' . escapeshellarg($dbVide);
        $out1 = (string) shell_exec($cmdVide . ' 2>&1');
        verifier('001→032 sur base vide', str_contains($out1, 'Migrations à jour.') && !str_contains($out1, 'ÉCHEC'), trim($out1));
        $out2 = (string) shell_exec($cmdVide . ' 2>&1');
        verifier('001→032 idempotente au 2e passage', str_contains($out2, 'Migrations à jour.') && !str_contains($out2, 'ÉCHEC'), trim($out2));

        // Base arrêtée à 025 et remplie
        $pdo025 = new PDO(
            sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $dbCfg['host'] ?? '127.0.0.1', (int) ($dbCfg['port'] ?? 3306), $db025),
            (string) ($dbCfg['user'] ?? 'root'),
            (string) ($dbCfg['password'] ?? ''),
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
        );
        $pdo025->exec(
            'CREATE TABLE IF NOT EXISTS schema_migrations (
                version VARCHAR(191) NOT NULL PRIMARY KEY,
                applique_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
        $files = glob(RACINE . '/database/migrations/*.sql') ?: [];
        sort($files);
        $insMig = $pdo025->prepare('INSERT INTO schema_migrations (version) VALUES (?)');
        foreach ($files as $f) {
            $nom = basename($f, '.sql');
            if ($nom > '025_forfaits') {
                continue;
            }
            $pdo025->exec((string) file_get_contents($f));
            $insMig->execute([$nom]);
        }

        // Données témoins avant 026..032
        $entId = uuid();
        $userId = uuid();
        $lieuId = uuid();
        $ttId = uuid();
        $tourId = uuid();
        $arretId = uuid();
        $protoId = uuid();
        $livId = uuid();
        $prodId = uuid();
        $today = date('Y-m-d');

        $pdo025->prepare("INSERT INTO entreprises (id, nom, depot_label, depot_lat, depot_lng) VALUES (?, 'Mig Test SA', 'Dépôt Lyon', 45.75, 4.85)")
            ->execute([$entId]);
        $pdo025->prepare("INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif) VALUES (?, ?, 'Chef Mig', 'mig@test.fr', ?, 'admin', 1)")
            ->execute([$userId, $entId, password_hash('Secret1234', PASSWORD_DEFAULT)]);
        $pdo025->prepare("INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, 'Épicerie Centrale', '12 Rue Victor Hugo', 45.751, 4.851, 'magasin')")
            ->execute([$lieuId, $entId]);
        $pdo025->prepare("INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, 'Matin Centre')")
            ->execute([$ttId, $entId]);
        $pdo025->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, date, tournee_type_nom, statut, depart_prevu) VALUES (?, ?, ?, ?, 'Matin Centre', 'terminee', '06:00:00')")
            ->execute([$tourId, $entId, $userId, $today]);
        $pdo025->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, statut) VALUES (?, ?, ?, ?, 1, 'fait')")
            ->execute([$arretId, $entId, $tourId, $lieuId]);
        $defJson = json_encode(['code' => 'magasin', 'etapes' => [['code' => 'A', 'nom' => 'Arrivée', 'regle' => 'ouverture', 'actions' => []]]]);
        $pdo025->prepare("INSERT INTO protocoles (id, entreprise_id, code, nom, version, actif, definition) VALUES (?, ?, 'magasin', 'Magasin', 1, 1, ?)")
            ->execute([$protoId, $entId, $defJson]);
        $pdo025->prepare("INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le, verrouille_le, responsable_nom) VALUES (?, ?, ?, ?, 1, 'verrouillee', 'A', '[\"A\"]', ?, ?, 'M. Dupont')")
            ->execute([$livId, $entId, $arretId, $protoId, "$today 07:00:00", "$today 07:15:00"]);
        $pdo025->prepare("INSERT INTO produits (id, entreprise_id, code_barres, libelle, actif) VALUES (?, ?, '3760000000001', 'Yaourt Nature', 1)")
            ->execute([$prodId, $entId]);

        $cmd025 = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(RACINE . '/scripts/migrate.php') . ' --name=' . escapeshellarg($db025);
        $out025 = (string) shell_exec($cmd025 . ' 2>&1');
        verifier('026→032 sur base 025 remplie', str_contains($out025, 'Migrations à jour.') && !str_contains($out025, 'ÉCHEC'), trim($out025));

        $rowEnt = $pdo025->query("SELECT nom, depot_label FROM entreprises WHERE id = '{$entId}'")->fetch();
        $rowLieu = $pdo025->query("SELECT nom, adresse, type FROM lieux WHERE id = '{$lieuId}'")->fetch();
        $rowLiv = $pdo025->query("SELECT statut, responsable_nom FROM livraisons WHERE id = '{$livId}'")->fetch();
        $rowProd = $pdo025->query("SELECT code_barres, libelle FROM produits WHERE id = '{$prodId}'")->fetch();
        verifier('données entreprise intactes après 026→032', $rowEnt === ['nom' => 'Mig Test SA', 'depot_label' => 'Dépôt Lyon']);
        verifier('données lieu intactes après 026→032', $rowLieu === ['nom' => 'Épicerie Centrale', 'adresse' => '12 Rue Victor Hugo', 'type' => 'magasin']);
        verifier('données livraison intactes après 026→032', $rowLiv === ['statut' => 'verrouillee', 'responsable_nom' => 'M. Dupont']);
        verifier('données produit intactes après 026→032', $rowProd === ['code_barres' => '3760000000001', 'libelle' => 'Yaourt Nature']);

        $out025b = (string) shell_exec($cmd025 . ' 2>&1');
        verifier('026→032 idempotente au 2e passage', str_contains($out025b, 'Migrations à jour.') && !str_contains($out025b, 'ÉCHEC'), trim($out025b));

        $tables032 = $pdo025->query("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = '{$db025}'")->fetchAll(PDO::FETCH_COLUMN);
        foreach (['unites', 'activites_reglages', 'consignes_mouvements', 'signalements', 'demandes_series', 'demandes_enlevement', 'bordereaux', 'deroules_brouillons', 'deroules_versions'] as $t) {
            verifier("table {$t} présente après 032", in_array($t, $tables032, true));
        }
    } finally {
        $root->exec("DROP DATABASE IF EXISTS `{$dbVide}`");
        $root->exec("DROP DATABASE IF EXISTS `{$db025}`");
    }
});

// ------------------------------------------------------------------ Banc API
$banc = new Banc('activites-v171', 8042);
$banc->demarrer();

// ------------------------------------------------------------------ 2. 8 types & contrôle serveur forfaits
section('2 · Les 8 types disponibles & contrôle serveur du forfait', static function () use ($banc): void {
    $codesAttendus = ['produits_frais', 'depose', 'colis', 'chr', 'pharmacie', 'palettes', 'collecte', 'personnalise'];
    $toutes = Activites::toutes();
    $codesDispos = array_column(array_filter($toutes, static fn (array $a): bool => (bool) $a['disponible']), 'code');
    foreach ($codesAttendus as $c) {
        verifier("type disponible : {$c}", in_array($c, $codesDispos, true));
    }

    $essentiel = $banc->entreprise('Essentiel Act', 'essentiel', ['mode' => 'manuel', 'chauffeurs_max' => 5], ['chef' => 'admin', 'c1' => 'chauffeur']);
    $pro = $banc->entreprise('Pro Act', 'pro', ['mode' => 'manuel', 'chauffeurs_max' => 5], ['chef' => 'admin', 'c1' => 'chauffeur']);
    $frais = $banc->entreprise('Frais Act', 'frais', ['mode' => 'manuel', 'chauffeurs_max' => 5], ['chef' => 'admin', 'c1' => 'chauffeur']);

    $sEss = $banc->connexion($essentiel['comptes']['chef']['email']);
    $sPro = $banc->connexion($pro['comptes']['chef']['email']);
    $sFrais = $banc->connexion($frais['comptes']['chef']['email']);

    // Routes exigeant Pro (preuves / produits_saisie)
    $routesPro = ['unites.liste', 'demandes.liste', 'consignes.soldes', 'signalements.liste', 'bordereaux.detail', 'ecarts.retrouver', 'produits.save'];
    foreach ($routesPro as $route) {
        $rEss = $banc->api($route, [], $sEss);
        verifier("essentiel · {$route} refusée (403 FORFAIT_FONCTION)", $rEss['status'] === 403 && $rEss['code'] === 'FORFAIT_FONCTION', $rEss['status'] . ' ' . $rEss['code']);
        $rPro = $banc->api($route, [], $sPro);
        verifier("pro · {$route} non bloquée par le forfait", $rPro['code'] !== 'FORFAIT_FONCTION', $rPro['status'] . ' ' . $rPro['code']);
    }

    // Éditeur Personnalisé (deroule.*) exige Pro (preuves)
    $rDerEss = $banc->api('deroule.lire', [], $sEss);
    verifier('essentiel · deroule.lire refusée (403)', $rDerEss['status'] === 403 && in_array($rDerEss['code'], ['FORFAIT_FONCTION', 'FORFAIT_INSUFFISANT'], true), $rDerEss['status'] . ' ' . $rDerEss['code']);
    $rDerPro = $banc->api('deroule.lire', [], $sPro);
    verifier('pro · deroule.lire autorisée', $rDerPro['status'] === 200, $rDerPro['status'] . ' ' . $rDerPro['code']);

    // Routes exigeant Frais & Magasins
    foreach (['preparation.semaine', 'produits.modele'] as $route) {
        $rPro = $banc->api($route, [], $sPro);
        verifier("pro · {$route} refusée (403 FORFAIT_FONCTION)", $rPro['status'] === 403 && $rPro['code'] === 'FORFAIT_FONCTION', $rPro['status'] . ' ' . $rPro['code']);
        $rFrais = $banc->api($route, [], $sFrais);
        verifier("frais · {$route} autorisée", $rFrais['code'] !== 'FORFAIT_FONCTION', $rFrais['status'] . ' ' . $rFrais['code']);
    }

    // Modules retournés par livraison.config pour Colis en Essentiel vs Pro
    $banc->api('activite.choisir', ['activite' => 'colis'], $sEss);
    $cfgEss = $banc->api('livraison.config', [], $sEss);
    verifier('essentiel + colis : module unites verrouillé', ($cfgEss['data']['modules']['unites'] ?? '') === 'verrouille', json_encode($cfgEss['data']['modules'] ?? null));
    $banc->api('activite.choisir', ['activite' => 'colis'], $sPro);
    $cfgPro = $banc->api('livraison.config', [], $sPro);
    verifier('pro + colis : module unites ouvert', ($cfgPro['data']['modules']['unites'] ?? '') === 'ouvert', json_encode($cfgPro['data']['modules'] ?? null));
});

// ------------------------------------------------------------------ 3. Changement refusé & aller-retour
section('3 · Changement refusé en tournée en cours & aller-retour conservant réglages', static function () use ($banc): void {
    $e = $banc->entreprise('AR Act', 'frais', ['mode' => 'manuel', 'chauffeurs_max' => 5], ['chef' => 'admin', 'c1' => 'chauffeur']);
    $sChef = $banc->connexion($e['comptes']['chef']['email']);
    $sChauf = $banc->connexion($e['comptes']['c1']['email']);

    $r1 = $banc->api('activite.choisir', ['activite' => 'produits_frais'], $sChef);
    verifier('choix produits_frais OK', $r1['status'] === 200);

    // Personnalise les motifs d'échec, les durées & la version du protocole produits_frais_magasin
    $rParam = $banc->api('protocoles.parametres.save', [
        'motifs_echec' => ['Client absent AR', 'Accès bloqué AR'],
    ], $sChef);
    verifier('motifs d’échec produits_frais enregistrés', $rParam['status'] === 200, $rParam['status'] . ' ' . $rParam['code']);
    $rDurees = $banc->api('settings.company.save', [
        'duree_magasin_min' => 27,
        'duree_boutique_min' => 14,
    ], $sChef);
    verifier('durées produits_frais enregistrées', $rDurees['status'] === 200, $rDurees['status'] . ' ' . $rDurees['code']);

    $banc->pdo->prepare("UPDATE protocoles SET version = 3 WHERE entreprise_id = ? AND code = 'produits_frais_magasin' AND actif = 1")->execute([$e['id']]);
    $vAvant = (int) $banc->un("SELECT version FROM protocoles WHERE entreprise_id = ? AND code = 'produits_frais_magasin' AND actif = 1", [$e['id']]);

    // Crée une tournée en cours → refus du changement
    $tourId = uuid();
    $banc->pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, date, tournee_type_nom, statut, depart_prevu) VALUES (?, ?, ?, ?, 'T En Cours', 'en_cours', '06:00:00')")
        ->execute([$tourId, $e['id'], $e['comptes']['c1']['id'], date('Y-m-d')]);
    $rRefus = $banc->api('activite.choisir', ['activite' => 'colis'], $sChef);
    verifier('changement refusé pendant tournée en cours (409 TOURNEES_EN_COURS)', $rRefus['status'] === 409 && $rRefus['code'] === 'TOURNEES_EN_COURS', $rRefus['status'] . ' ' . $rRefus['code']);

    // Termine la tournée → aller vers Colis puis retour à Produits frais
    $banc->pdo->prepare("UPDATE tournees SET statut = 'terminee' WHERE id = ?")->execute([$tourId]);
    $rColis = $banc->api('activite.choisir', ['activite' => 'colis'], $sChef);
    verifier('bascule vers colis autorisée après fin de tournée', $rColis['status'] === 200);
    $rRetour = $banc->api('activite.choisir', ['activite' => 'produits_frais'], $sChef);
    verifier('retour vers produits_frais OK', $rRetour['status'] === 200);

    $vApres = (int) $banc->un("SELECT version FROM protocoles WHERE entreprise_id = ? AND code = 'produits_frais_magasin' AND actif = 1", [$e['id']]);
    $cfgApres = $banc->api('livraison.config', [], $sChauf)['data'] ?? [];
    $motifsLabels = array_column($cfgApres['activite_def']['motifs_echec'] ?? [], 'label');
    verifier('protocole magasin version 3 intact après aller-retour', $vAvant === 3 && $vApres === $vAvant, "avant={$vAvant} apres={$vApres}");
    verifier('motifs personnalisés intacts après aller-retour', in_array('Client absent AR', $motifsLabels, true), json_encode($cfgApres['activite_def']['motifs_echec'] ?? null));
    verifier('durées personnalisées intactes après aller-retour', (int) ($rRetour['data']['reglages']['dureeMagasinMin'] ?? 0) === 27 && (int) ($rRetour['data']['reglages']['dureeBoutiqueMin'] ?? 0) === 14, json_encode($rRetour['data']['reglages'] ?? null));
});

// ------------------------------------------------------------------ 4 & 5. Livraison figée & ancienne fiche
section('4 & 5 · Livraison ouverte figée & ancienne fiche après changement d’activité', static function () use ($banc): void {
    $e = $banc->entreprise('Figee Act', 'frais', ['mode' => 'manuel', 'chauffeurs_max' => 5], ['chef' => 'admin', 'c1' => 'chauffeur']);
    $sChef = $banc->connexion($e['comptes']['chef']['email']);
    $sChauf = $banc->connexion($e['comptes']['c1']['email']);

    $banc->api('activite.choisir', ['activite' => 'chr'], $sChef);
    $lieuId = uuid();
    $tourId = uuid();
    $arretId = uuid();
    $today = date('Y-m-d');
    $banc->pdo->prepare("INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, 'Bistro du Port', '4 Quai Rambaud', 45.74, 4.82, 'magasin')")
        ->execute([$lieuId, $e['id']]);
    $banc->pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, date, tournee_type_nom, statut, depart_prevu) VALUES (?, ?, ?, ?, 'T CHR', 'en_cours', '06:00:00')")
        ->execute([$tourId, $e['id'], $e['comptes']['c1']['id'], $today]);
    $banc->pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, statut) VALUES (?, ?, ?, ?, 1, 'prevu')")
        ->execute([$arretId, $e['id'], $tourId, $lieuId]);

    $cfgChr = $banc->api('livraison.config', [], $sChauf)['data'] ?? [];
    $protoChr = $cfgChr['protocoles']['magasin'] ?? null;
    $protoChrId = (string) ($protoChr['id'] ?? '');
    $livId = uuid();
    $rOuv = $banc->api('livraison.enregistrer', [
        'id' => $livId,
        'arret_id' => $arretId,
        'protocole_id' => $protoChrId,
        'statut' => 'en_cours',
        'etape_courante' => 'A',
        'etapes_validees' => [],
        'ouverte_le' => $today . 'T08:00:00Z',
        'reponses' => [],
    ], $sChauf);
    verifier('livraison CHR ouverte', $rOuv['status'] === 200, $rOuv['status'] . ' ' . $rOuv['code'] . ' proto=' . $protoChrId);
    $protoIdInit = (string) $banc->un('SELECT protocole_id FROM livraisons WHERE id = ?', [$livId]);
    $protoVerInit = (int) $banc->un('SELECT protocole_version FROM livraisons WHERE id = ?', [$livId]);

    // Change les paramètres (seuil froid) → nouvelle version du protocole CHR
    $rSave = $banc->api('protocoles.parametres.save', ['seuils_temp' => ['froid' => 2.5, 'surgele' => -19.0]], $sChef);
    verifier('paramètres CHR modifiés', $rSave['status'] === 200, $rSave['status'] . ' ' . $rSave['code']);

    // Relit la fiche de la livraison ouverte : même protocole_id & version
    $rFiche1 = $banc->api('livraison.fiche', ['arret_id' => $arretId], $sChauf);
    $defFiche1 = $rFiche1['data']['livraison']['definition'] ?? [];
    verifier('livraison ouverte garde son protocole_id et version', $protoIdInit !== '' && (string) $banc->un('SELECT protocole_id FROM livraisons WHERE id = ?', [$livId]) === $protoIdInit && (int) $banc->un('SELECT protocole_version FROM livraisons WHERE id = ?', [$livId]) === $protoVerInit);
    verifier('fiche ouverte contient une définition CHR non vide', is_array($defFiche1) && !empty($defFiche1['etapes'] ?? []), json_encode(array_keys($rFiche1['data']['livraison'] ?? [])));

    // Termine la tournée puis passe à Colis → l'ancienne fiche garde les mots de la CHR
    $banc->pdo->prepare("UPDATE tournees SET statut = 'terminee' WHERE id = ?")->execute([$tourId]);
    $rColis = $banc->api('activite.choisir', ['activite' => 'colis'], $sChef);
    verifier('changement vers Colis après fin tournée CHR', $rColis['status'] === 200);

    $rFicheApres = $banc->api('livraison.fiche', ['arret_id' => $arretId], $sChef);
    $jsonApres = json_encode($rFicheApres['data'] ?? []);
    verifier('ancienne fiche CHR garde ses mots après passage à Colis',
        $rFicheApres['status'] === 200
        && (str_contains((string) $jsonApres, 'chr') || str_contains((string) $jsonApres, 'consigne')),
        substr((string) $jsonApres, 0, 260)
    );
});

// ------------------------------------------------------------------ 6. Parité PHP / JS
section('6 · Parité moteur PHP / JS (conditions, seuils, étapes, défauts)', static function (): void {
    $def = [
        'etapes' => [
            [
                'code' => 'A', 'regle' => 'ouverture',
                'actions' => [
                    ['code' => 'temp', 'bloc' => 'mesure', 'obligatoire' => true, 'seuil_max' => -18.0],
                    ['code' => 'decision_temp', 'bloc' => 'choix', 'obligatoire' => true, 'options' => ['refuser', 'reserver'], 'si' => ['etape' => 'A', 'action' => 'temp', 'valeurs' => ['hors_seuil']]],
                ],
            ],
            [
                'code' => 'B', 'regle' => 'groupe_libre',
                'actions' => [
                    ['code' => 'flag', 'bloc' => 'choix', 'obligatoire' => true, 'options' => ['oui', 'non']],
                    ['code' => 'raison', 'bloc' => 'texte', 'obligatoire' => true, 'si' => ['etape' => 'B', 'action' => 'flag', 'valeurs' => ['non']]],
                ],
            ],
            [
                'code' => 'C', 'regle' => 'sequence',
                'actions' => [['code' => 'note', 'bloc' => 'texte', 'obligatoire' => false]],
            ],
            [
                'code' => 'D', 'regle' => 'cloture',
                'actions' => [['code' => 'nom', 'bloc' => 'texte', 'obligatoire' => true]],
            ],
        ],
    ];

    $casMoteur = [
        ['nom' => 'flag=oui sans raison -> B satisfaite', 'etape' => 'B', 'rep' => ['B' => ['flag' => ['valeur' => 'oui']]]],
        ['nom' => 'flag=non sans raison -> B refusée', 'etape' => 'B', 'rep' => ['B' => ['flag' => ['valeur' => 'non']]]],
        ['nom' => 'flag=non avec raison -> B satisfaite', 'etape' => 'B', 'rep' => ['B' => ['flag' => ['valeur' => 'non'], 'raison' => ['texte' => 'Fermé']]]],
        ['nom' => 'C facultative vide -> C satisfaite', 'etape' => 'C', 'rep' => []],
        ['nom' => 'D sans nom -> D refusée', 'etape' => 'D', 'rep' => []],
        ['nom' => 'D avec nom -> D satisfaite', 'etape' => 'D', 'rep' => ['D' => ['nom' => ['texte' => 'Karim']]]],
    ];

    $casDefauts = [
        ['texte' => 'EN-AAAAA : carton percé ; EN-BBBBB : coin mouillé', 'codes' => ['EN-AAAAA', 'EN-BBBBB']],
        ['texte' => 'Palette humide ; EN-AAAAA : poignée cassée', 'codes' => ['EN-AAAAA', 'EN-BBBBB']],
        ['texte' => 'EN-AAAAA :', 'codes' => ['EN-AAAAA']],
        ['texte' => 'Défaut global sans code', 'codes' => ['EN-AAAAA']],
        ['texte' => 'EN-AAAAA-2 : déchiré ; EN-AAAAA : plié', 'codes' => ['EN-AAAAA', 'EN-AAAAA-2']],
    ];

    $phpMoteur = array_map(static fn (array $c): bool => MoteurProtocole::obligationsSatisfaites($def, $c['etape'], $c['rep'], []), $casMoteur);
    $phpDefauts = array_map(static fn (array $c): array => CodeCollecte::extraireDefautsParUnite($c['texte'], $c['codes']), $casDefauts);
    $phpApplic = [
        MoteurProtocole::actionApplicable($def['etapes'][1]['actions'][1], ['B' => ['flag' => ['valeur' => 'oui']]]),
        MoteurProtocole::actionApplicable($def['etapes'][1]['actions'][1], ['B' => ['flag' => ['valeur' => 'non']]]),
    ];

    $entree = json_encode(['def' => $def, 'casMoteur' => $casMoteur, 'casDefauts' => $casDefauts], JSON_THROW_ON_ERROR);
    $racineUrl = 'file:///' . str_replace('\\', '/', (string) realpath(RACINE));
    $script = <<<JS
import { obligationsEtapeSatisfaite, actionApplicable } from '{$racineUrl}/public/assets/js/livraison/moteur.js';
import { extraireDefautsParUnite } from '{$racineUrl}/public/assets/js/livraison/code-collecte.js';
const fs = await import('node:fs');
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const moteur = data.casMoteur.map((c) => obligationsEtapeSatisfaite(data.def, c.etape, c.rep, []));
const defauts = data.casDefauts.map((c) => extraireDefautsParUnite(c.texte, c.codes));
const applic = [
  actionApplicable(data.def.etapes[1].actions[1], { B: { flag: { valeur: 'oui' } } }),
  actionApplicable(data.def.etapes[1].actions[1], { B: { flag: { valeur: 'non' } } }),
];
console.log(JSON.stringify({ moteur, defauts, applic }));
JS;
    $tmp = tempnam(sys_get_temp_dir(), 'pl-parite-') . '.mjs';
    file_put_contents($tmp, $script);
    $inFile = tempnam(sys_get_temp_dir(), 'pl-parite-in-');
    file_put_contents($inFile, $entree);
    try {
        $jsOut = (string) shell_exec('node ' . escapeshellarg($tmp) . ' < ' . escapeshellarg($inFile) . ' 2>&1');
        $js = json_decode($jsOut, true);
        verifier('script JS de parité exécuté', is_array($js), $jsOut);
        if (is_array($js)) {
            foreach ($casMoteur as $i => $c) {
                verifier("parité moteur : {$c['nom']}", ($phpMoteur[$i] ?? null) === ($js['moteur'][$i] ?? null), 'php=' . json_encode($phpMoteur[$i]) . ' js=' . json_encode($js['moteur'][$i] ?? null));
            }
            verifier('parité actionApplicable', $phpApplic === ($js['applic'] ?? null), json_encode($phpApplic) . ' vs ' . json_encode($js['applic'] ?? null));
            foreach ($casDefauts as $i => $c) {
                verifier("parité extraireDefautsParUnite #{$i}", $phpDefauts[$i] === ($js['defauts'][$i] ?? null), json_encode($phpDefauts[$i]) . ' vs ' . json_encode($js['defauts'][$i] ?? null));
            }
        }
    } finally {
        @unlink($tmp);
        @unlink($inFile);
    }
});

bilan();
