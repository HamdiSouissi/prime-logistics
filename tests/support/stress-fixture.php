<?php
declare(strict_types=1);

/**
 * Jeu de données de VOLUME pour le stress test (branche v1.5-stress). Base `prime_stress` UNIQUEMENT,
 * sur le MySQL isolé du stress test (127.0.0.1:3399, voir scripts/stress/serveurs.mjs). Jamais la base principale.
 *
 * Usage : php tests/support/stress-fixture.php setup --palier=S|M|L|XL [--multi] [--url=http://127.0.0.1:8090]
 *         php tests/support/stress-fixture.php taille      (taille de la base et 10 plus grosses tables, JSON)
 *         php tests/support/stress-fixture.php cleanup     (supprime la base ET les médias des entreprises de test)
 *
 * setup recrée la base (migrations) puis insère, par lots multi-lignes en transactions :
 *  - l'entreprise « STRESS Principale » aux dimensions du palier (chauffeurs / dispatchers / préparateurs / points / tournées types)
 *    + 1 administrateur ; historique de 12 mois (S, M, L) ou 3 mois (XL), jours ouvrés (≈ 22 par mois), une tournée par chauffeur
 *    et par jour, 12 à 20 arrêts, 5 % d'échecs ; livraisons complètes (protocole Magasin A à D, périmés, BL, signature) ;
 *  - catalogue de 50 000 produits à code-barres (entreprise principale) ;
 *  - avec --multi : 20 entreprises de taille M (structure M, historique réduit à 1 mois : choix noté dans docs/STRESS-TEST.md) ;
 *  - affectations (« prévue ») pour aujourd'hui et les 10 jours suivants, préparations des 5 prochains jours ouvrés.
 * Choix de volume : le détail des réponses et des médias (photos, signature) n'existe que sur les 90 derniers jours
 * (conservation des photos = 90 jours) ; plus ancien, on garde livraison + lignes périmés/BL (utilisées par les statistiques).
 * Les médias sont des références en base vers un petit lot de fichiers partagés (storage/medias/<entreprise>/stress/).
 *
 * Comptes : admin@principale.stress, dispatcherNN@…, preparateurNN@…, chauffeurNNN@principale.stress ; multi : …@eNN.stress.
 * Mot de passe de test : StressTest1x.
 */
const MDP = 'StressTest1x';
const PORT_DB = 3399;
$mode = $argv[1] ?? '';
$opt = [];
foreach (array_slice($argv, 2) as $a) {
    if (preg_match('/^--([^=]+)(?:=(.*))?$/', $a, $m) === 1) {
        $opt[$m[1]] = $m[2] ?? true;
    }
}
$racine = dirname(__DIR__, 2);
$pdoRoot = static function (?string $base = null): PDO {
    $dsn = 'mysql:host=127.0.0.1;port=' . PORT_DB . ';charset=utf8mb4' . ($base !== null ? ';dbname=' . $base : '');

    return new PDO($dsn, 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
};
const BASE = 'prime_stress';
const ENT_PRINCIPALE = 'aaaaaaaa-0000-4000-8000-000000000001';
$idEntreprise = static fn (int $n): string => sprintf('aaaaaaaa-0000-4000-8000-%012x', $n);
/** Identifiant déterministe et unique : kind (type d'objet) + n (compteur) dans une entreprise e. */
$uid = static fn (int $e, int $kind, int $n): string => sprintf('%02x%02x%04x-5757-4000-8000-%012x', $e, $kind, 0, $n);

if ($mode === 'cleanup') {
    $pdo = $pdoRoot();
    $ids = [];
    try {
        $ids = $pdo->query('SELECT id FROM ' . BASE . ".entreprises WHERE id LIKE 'aaaaaaaa-0000-4000-8000-%'")->fetchAll(PDO::FETCH_COLUMN);
    } catch (Throwable) {
        // base déjà absente
    }
    $ids = array_unique(array_merge($ids, [ENT_PRINCIPALE], array_map($idEntreprise, range(1, 25))));
    $rm = static function (string $d) use (&$rm): void {
        if (!is_dir($d)) {
            return;
        }
        foreach (scandir($d) ?: [] as $f) {
            if ($f === '.' || $f === '..') {
                continue;
            }
            is_dir("$d/$f") ? $rm("$d/$f") : @unlink("$d/$f");
        }
        @rmdir($d);
    };
    foreach ($ids as $id) {
        if (str_starts_with((string) $id, 'aaaaaaaa-0000-4000-8000-')) { // garde : seulement les entreprises de test
            $rm($racine . '/storage/medias/' . $id);
        }
    }
    $pdo->exec('DROP DATABASE IF EXISTS ' . BASE);
    echo json_encode(['ok' => true, 'action' => 'cleanup', 'entreprises_medias_supprimes' => count($ids)]) . PHP_EOL;
    exit(0);
}
if ($mode === 'taille') {
    $pdo = $pdoRoot(BASE);
    $t = $pdo->query("SELECT table_name AS t, table_rows AS lignes, ROUND((data_length + index_length)/1048576, 1) AS mo, ROUND(data_length/1048576,1) AS donnees_mo, ROUND(index_length/1048576,1) AS index_mo
        FROM information_schema.tables WHERE table_schema = '" . BASE . "' ORDER BY (data_length + index_length) DESC")->fetchAll();
    $total = array_sum(array_map(static fn ($r) => (float) $r['mo'], $t));
    echo json_encode(['base_mo' => round($total, 1), 'plus_grosses' => array_slice($t, 0, 10), 'toutes' => $t], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
    exit(0);
}
if ($mode !== 'setup') {
    fwrite(STDERR, "Usage : setup --palier=S|M|L|XL [--multi] | taille | cleanup\n");
    exit(1);
}

// chauffeurs / dispatchers / préparateurs / points / tournées types / mois d'historique
$PALIERS = [
    'S' => [10, 2, 1, 300, 10, 12],
    'M' => [50, 5, 3, 1500, 50, 12],
    'L' => [200, 15, 10, 6000, 200, 12],
    'XL' => [500, 30, 25, 15000, 500, 3],
];
$palier = strtoupper((string) ($opt['palier'] ?? 'S'));
if (!isset($PALIERS[$palier])) {
    fwrite(STDERR, "Palier inconnu.\n");
    exit(1);
}
$multi = isset($opt['multi']);
$t0 = microtime(true);
mt_srand(5757);
date_default_timezone_set('Europe/Paris');

// ------------------------------------------------------------------ base neuve + migrations
$root = $pdoRoot();
$root->exec('DROP DATABASE IF EXISTS ' . BASE);
$root->exec('CREATE DATABASE ' . BASE . ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
$pdo = $pdoRoot(BASE);
foreach (glob($racine . '/database/migrations/*.sql') ?: [] as $f) {
    $pdo->exec((string) file_get_contents($f));
}
// Chargement rapide (réglages de SESSION et un réglage global remis à 1 en fin de setup, sur notre MySQL isolé uniquement).
$pdo->exec('SET unique_checks = 0, foreign_key_checks = 0');
$pdo->exec('SET GLOBAL innodb_flush_log_at_trx_commit = 2');

$hash = password_hash(MDP, PASSWORD_DEFAULT);
$aujourdhui = new DateTimeImmutable('today');

/** Tampon d'insertion multi-lignes : ajoute une ligne (déjà échappée en SQL), vide tous les N. */
final class Lot
{
    private array $lignes = [];
    public int $total = 0;

    public function __construct(private PDO $pdo, private string $entete, private int $taille = 1500)
    {
    }

    public function ajouter(string $ligneSql): void
    {
        $this->lignes[] = $ligneSql;
        ++$this->total;
        if (count($this->lignes) >= $this->taille) {
            $this->vider();
        }
    }

    public function vider(): void
    {
        if ($this->lignes !== []) {
            $this->pdo->exec($this->entete . ' VALUES ' . implode(',', $this->lignes));
            $this->lignes = [];
        }
    }
}
$q = static fn (?string $s): string => $s === null ? 'NULL' : "'" . str_replace(["\\", "'"], ["\\\\", "''"], $s) . "'";
$n = static fn (int|float|null $v): string => $v === null ? 'NULL' : (string) $v;

// ------------------------------------------------------------------ fichiers médias partagés (petits)
function preparerMedias(string $racine, string $ent): array
{
    $dossier = $racine . '/storage/medias/' . $ent . '/stress';
    @mkdir($dossier, 0777, true);
    $pool = [];
    for ($k = 0; $k < 10; ++$k) {
        $img = imagecreatetruecolor(96, 72);
        imagefilledrectangle($img, 0, 0, 96, 72, imagecolorallocate($img, 40 + $k * 15, 120, 200 - $k * 10));
        imagestring($img, 3, 6, 28, 'STRESS ' . $k, imagecolorallocate($img, 255, 255, 255));
        imagejpeg($img, "$dossier/photo$k.jpg", 70);
        $pool[] = $ent . "/stress/photo$k.jpg";
    }
    $sig = imagecreatetruecolor(120, 40);
    imagefilledrectangle($sig, 0, 0, 120, 40, imagecolorallocate($sig, 255, 255, 255));
    imageline($sig, 5, 30, 110, 8, imagecolorallocate($sig, 0, 0, 0));
    imagepng($sig, "$dossier/signature.png");

    return ['pool' => $pool, 'signature' => $ent . '/stress/signature.png', 'taille_photo' => (int) filesize("$dossier/photo0.jpg"), 'taille_sig' => (int) filesize("$dossier/signature.png")];
}

$stats = ['entreprises' => 0, 'tournees' => 0, 'arrets' => 0, 'livraisons' => 0, 'medias' => 0, 'reponses' => 0, 'lignes' => 0, 'evenements' => 0, 'produits' => 0, 'lieux' => 0];

/**
 * Peuple UNE entreprise. $e = numéro (1 = principale), $dim = [chauffeurs, dispatchers, préparateurs, points, types, mois],
 * $catalogue = nombre de produits, $slug = suffixe e-mail.
 */
$peupler = static function (int $e, string $nom, string $slug, array $dim, int $catalogue) use ($pdo, $racine, $hash, $aujourdhui, $uid, $idEntreprise, $q, $n, &$stats): void {
    [$nbChauf, $nbDisp, $nbPrep, $nbPoints, $nbTypes, $mois] = $dim;
    $ent = $idEntreprise($e);
    $med = preparerMedias($racine, $ent);
    $pdo->exec('INSERT INTO entreprises (id, nom, depot_label, depot_lat, depot_lng, heure_depart_habituelle, duree_magasin_min, duree_boutique_min, activite)
        VALUES (' . $q($ent) . ', ' . $q($nom) . ", 'Dépôt Gerland', 45.7350000, 4.8420000, '05:30:00', 20, 5, NULL)");
    $pdo->beginTransaction();

    // ---- comptes
    $comptes = new Lot($pdo, 'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)');
    $adminId = $uid($e, 1, 1);
    $comptes->ajouter('(' . implode(',', [$q($adminId), $q($ent), $q('Admin ' . $nom), $q("admin@$slug.stress"), $q($hash), "'admin'", 1, 0]) . ')');
    $chauffeurs = [];
    for ($i = 1; $i <= $nbChauf; ++$i) {
        $id = $uid($e, 2, $i);
        $chauffeurs[] = $id;
        $comptes->ajouter('(' . implode(',', [$q($id), $q($ent), $q(sprintf('Chauffeur %03d', $i)), $q(sprintf('chauffeur%03d@%s.stress', $i, $slug)), $q($hash), "'chauffeur'", 1, 0]) . ')');
    }
    for ($i = 1; $i <= $nbDisp; ++$i) {
        $comptes->ajouter('(' . implode(',', [$q($uid($e, 3, $i)), $q($ent), $q(sprintf('Dispatcher %02d', $i)), $q(sprintf('dispatcher%02d@%s.stress', $i, $slug)), $q($hash), "'dispatcher'", 1, 0]) . ')');
    }
    for ($i = 1; $i <= $nbPrep; ++$i) {
        $comptes->ajouter('(' . implode(',', [$q($uid($e, 4, $i)), $q($ent), $q(sprintf('Préparateur %02d', $i)), $q(sprintf('preparateur%02d@%s.stress', $i, $slug)), $q($hash), "'preparateur'", 1, 0]) . ')');
    }
    $comptes->vider();

    // ---- lieux (points) : nuage autour de Lyon, trié en grille pour des tournées géographiquement cohérentes
    $lieuxTries = [];
    $enseignes = ['carrefour-city', 'franprix', 'monoprix', 'intermarche', 'g20', 'auchan'];
    $lots = new Lot($pdo, 'INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, enseigne)');
    $info = [];
    for ($i = 1; $i <= $nbPoints; ++$i) {
        $boutique = $i % 10 === 0;
        $lat = 45.55 + mt_rand(0, 40000) / 100000;   // ≈ 45,55 – 45,95
        $lng = 4.60 + mt_rand(0, 50000) / 100000;    // ≈ 4,60 – 5,10
        $id = $uid($e, 5, $i);
        $nomLieu = sprintf('ST Lieu %05d', $i);
        $adr = sprintf('%d Rue Fictive %d, 69%03d Ville %d', $i % 200 + 1, $i, $i % 999, $i % 60);
        $info[$id] = [$nomLieu, $adr, $boutique, $lat, $lng];
        $lots->ajouter('(' . implode(',', [$q($id), $q($ent), $q($nomLieu), $q($adr), sprintf('%.7f', $lat), sprintf('%.7f', $lng), $boutique ? "'boutique'" : "'magasin'", $boutique ? 'NULL' : $q($enseignes[$i % 6])]) . ')');
    }
    $lots->vider();
    // Tri par cellule de grille (≈ 5 km) puis par longitude : des points voisins se retrouvent côte à côte.
    $ids = array_keys($info);
    usort($ids, static fn ($a, $b) => [intdiv((int) ($info[$a][3] * 20), 1), $info[$a][4]] <=> [intdiv((int) ($info[$b][3] * 20), 1), $info[$b][4]]);

    // ---- tournées types : 12 à 20 points ; 3 grosses tournées (50, 75, 99 points) pour les tests d'optimisation
    $types = [];
    $insType = new Lot($pdo, 'INSERT INTO tournees_types (id, entreprise_id, nom)');
    $insTL = new Lot($pdo, 'INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position)');
    $pas = max(1, intdiv(max(1, count($ids) - 120), max(1, $nbTypes)));
    for ($t = 1; $t <= $nbTypes; ++$t) {
        $taille = $t === 1 ? 99 : ($t === 2 ? 75 : ($t === 3 ? 50 : mt_rand(12, 20)));
        $taille = min($taille, count($ids));
        $idType = $uid($e, 6, $t);
        $depart = (($t - 1) * $pas) % max(1, count($ids) - $taille + 1);
        $liste = array_slice($ids, $depart, $taille);
        $nomType = $t === 1 ? 'ST Gros 99' : ($t === 2 ? 'ST Gros 75' : ($t === 3 ? 'ST Moyen 50' : sprintf('ST Tournée %03d', $t)));
        $insType->ajouter('(' . $q($idType) . ',' . $q($ent) . ',' . $q($nomType) . ')');
        foreach ($liste as $pos => $lid) {
            $insTL->ajouter('(' . $q($idType) . ',' . $q($lid) . ',' . ($pos + 1) . ')');
        }
        $types[$idType] = ['nom' => $nomType, 'lieux' => $liste];
    }
    $insType->vider();
    $insTL->vider();
    $typeIds = array_keys($types);
    $typesHist = array_values(array_filter($typeIds, static fn ($t) => count($types[$t]['lieux']) <= 20)); // historique : 12 à 20 arrêts
    if ($typesHist === []) {
        $typesHist = $typeIds;
    }

    // ---- catalogue produits (codes-barres EAN-13 factices)
    $prod = new Lot($pdo, 'INSERT INTO produits (id, entreprise_id, code_barres, libelle, categorie)', 2000);
    $cats = ['Fruits', 'Légumes', 'Laitier', 'Boucherie', 'Poisson', 'Traiteur', 'Boulangerie'];
    for ($i = 1; $i <= $catalogue; ++$i) {
        $prod->ajouter('(' . implode(',', [$q($uid($e, 7, $i)), $q($ent), $q(sprintf('3%012d', $e * 1000000 + $i)), $q(sprintf('Produit frais n°%05d', $i)), $q($cats[$i % 7])]) . ')');
    }
    $prod->vider();
    $stats['produits'] += $catalogue;

    $pdo->commit();

    // ---- protocoles : posés via l'API (activite.choisir) dans l'étape suivante ; ici on prévoit des identifiants fixes
    // (les lignes protocoles sont insérées par le bloc « protocoles » après le choix d'activité, voir fin du fichier)
    $stats['entreprises']++;
    $stats['lieux'] += $nbPoints;
    $GLOBALS['ENTREPRISES'][$e] = compact('ent', 'chauffeurs', 'types', 'typeIds', 'typesHist', 'info', 'med', 'mois', 'slug', 'nbPrep', 'catalogue');
};

$dimPrincipale = $PALIERS[$palier];
$peupler(1, 'STRESS Principale', 'principale', $dimPrincipale, 50000);
if ($multi) {
    for ($k = 2; $k <= 21; ++$k) {
        $dim = $PALIERS['M'];
        $dim[5] = 1; // 1 mois d'historique pour les 20 entreprises supplémentaires
        $peupler($k, sprintf('STRESS Entreprise %02d', $k), sprintf('e%02d', $k), $dim, 500);
    }
}

// ------------------------------------------------------------------ activité + protocoles via l'API admin (comme un vrai administrateur)
$url = rtrim((string) ($opt['url'] ?? 'http://127.0.0.1:8090'), '/');
$appel = static function (string $action, array $corps, ?array $session) use ($url): array {
    $entetes = ['X-Requested-With: PrimeLogistics', 'Origin: ' . preg_replace('#^(https?://[^/]+).*$#', '$1', $url), 'Content-Type: application/json'];
    if ($session !== null) {
        $entetes[] = 'Cookie: pl_session=' . $session['cookie'];
        $entetes[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $cookie = null;
    $ch = curl_init($url . '/api/?action=' . $action);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 60, CURLOPT_HTTPHEADER => $entetes,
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
$protos = []; // e => [magasin => [id, version], boutique => [id, version]]
foreach ($GLOBALS['ENTREPRISES'] as $e => $d) {
    $ent0 = $d['ent'];
    $r = $appel('auth.login', ['email' => "admin@{$d['slug']}.stress", 'password' => MDP], null);
    if ($r['status'] !== 200 || $r['cookie'] === null) {
        fwrite(STDERR, "Connexion admin refusée (HTTP {$r['status']}) : le serveur de stress tourne-t-il sur {$url} ?\n");
        exit(1);
    }
    $s = ['cookie' => $r['cookie'], 'csrf' => (string) $r['body']['data']['csrf']];
    $a = $appel('activite.choisir', ['activite' => 'produits_frais'], $s);
    if ($a['status'] !== 200) {
        fwrite(STDERR, "activite.choisir refusé (HTTP {$a['status']}) pour l'entreprise {$e}\n");
        exit(1);
    }
    $prot = static function (string $code) use ($pdo, $q, $ent0): array {
        $l = $pdo->query('SELECT id, version FROM protocoles WHERE entreprise_id = ' . $q($ent0) . ' AND code = ' . $q($code) . ' AND actif = 1 ORDER BY version DESC LIMIT 1')->fetch();

        return $l ? [(string) $l['id'], (int) $l['version']] : ['', 0];
    };
    $protos[$e] = ['magasin' => $prot('produits_frais_magasin'), 'boutique' => $prot('depose_boutique')];
    if ($protos[$e]['boutique'][0] === '') {
        $protos[$e]['boutique'] = $protos[$e]['magasin'];
    }
    $appel('auth.logout', [], $s);
}

// ------------------------------------------------------------------ historique, livraisons, affectations
$fmt = static fn (int $ts): string => date('Y-m-d H:i:s', $ts);
$jourOuvre = static fn (DateTimeImmutable $d): bool => (int) $d->format('N') <= 5;
$motifs = ['Magasin fermé', 'Responsable absent', 'Accès impossible', 'Refus de réception'];
$libellesPerime = ['Salade 250 g', 'Yaourt nature x4', 'Poulet rôti', 'Saumon fumé', 'Jambon blanc', 'Fromage frais', 'Tomates grappe'];

$debutSql = $pdo->query('SELECT 1')->fetchColumn();
foreach ($GLOBALS['ENTREPRISES'] as $e => $d) {
    ['ent' => $ent, 'chauffeurs' => $chauffeurs, 'types' => $types, 'typesHist' => $typesHist, 'typeIds' => $typeIds, 'info' => $info, 'med' => $med, 'mois' => $mois, 'catalogue' => $catalogue] = $d;
    $pdo->beginTransaction();
    $aff = new Lot($pdo, 'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut)', 3000);
    $tou = new Lot($pdo, 'INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, statut, date, depart_prevu, depart_reel, fin_reelle, distance_m, conduite_s, sur_place_s, pauses_s, duree_prevue_s, distance_prevue_m)', 2000);
    $arr = new Lot($pdo, 'INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, lieu_nom, lieu_adresse, position, statut, arrivee_prevue, arrivee_reelle, fin_sur_place, duree_s, retard_min, motif_echec)', 2000);
    $liv = new Lot($pdo, 'INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le, verrouille_le, responsable_nom)', 2000);
    $rep = new Lot($pdo, 'INSERT INTO livraison_reponses (livraison_id, etape, action, valeur)', 3000);
    $lig = new Lot($pdo, 'INSERT INTO livraison_lignes (id, livraison_id, type, produit_id, code_barres, libelle, qte_initiale, qte_finale, motif, note, source, position)', 3000);
    $med2 = new Lot($pdo, 'INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, temperature, pris_le, lat, lng, octets, recu_le)', 3000);
    $evt = new Lot($pdo, 'INSERT INTO evenements (id, entreprise_id, utilisateur_id, tournee_id, arret_id, type, contenu, heure_telephone, recu_le)', 3000);
    $cpt = ['aff' => 0, 'tour' => 0, 'arret' => 0, 'liv' => 0, 'lig' => 0, 'evt' => 0, 'med' => 0];
    $jours = 0;
    $limite = $aujourdhui->modify("-{$mois} months");
    $horsRetention = $aujourdhui->modify('-90 days');
    $recent30 = $aujourdhui->modify('-30 days');
    $idxType = 0;
    for ($j = 1; ; ++$j) {
        $date = $aujourdhui->modify("-{$j} days");
        if ($date < $limite) {
            break;
        }
        if (!$jourOuvre($date)) {
            continue;
        }
        $enRetention = $date >= $horsRetention;
        $avecEvt = $date >= $recent30;
        $base = (int) $date->setTime(0, 0)->format('U');
        foreach ($chauffeurs as $ci => $chauffeur) {
            $typeId = $typesHist[($ci + $j) % count($typesHist)];
            $t = $types[$typeId];
            $idAff = $uid($e, 8, ++$cpt['aff']);
            $idTour = $uid($e, 9, ++$cpt['tour']);
            $aff->ajouter('(' . implode(',', [$q($idAff), $q($ent), $q($date->format('Y-m-d')), $q($typeId), $q($chauffeur), "'05:30:00'", "'terminee'"]) . ')');
            $depart = $base + 5 * 3600 + 30 * 60 + mt_rand(0, 900);
            $cur = $depart + 1500;
            $sur = 0;
            $lignesArrets = [];
            foreach ($t['lieux'] as $pos => $lid) {
                $duree = mt_rand(300, 1500);
                $echec = mt_rand(1, 100) <= 5;
                $retard = mt_rand(-10, 25);
                $arrivee = $cur + $retard * 60;
                $fin = $arrivee + $duree;
                $idArret = $uid($e, 10, ++$cpt['arret']);
                $arr->ajouter('(' . implode(',', [$q($idArret), $q($ent), $q($idTour), $q($lid), $q($info[$lid][0]), $q($info[$lid][1]), $pos + 1,
                    $echec ? "'echec'" : "'fait'", $q($fmt($cur)), $q($fmt($arrivee)), $echec ? 'NULL' : $q($fmt($fin)), $echec ? 'NULL' : $duree, $retard, $echec ? $q($motifs[$pos % 4]) : 'NULL']) . ')');
                if ($avecEvt) {
                    $evt->ajouter('(' . implode(',', [$q($uid($e, 11, ++$cpt['evt'])), $q($ent), $q($chauffeur), $q($idTour), $q($idArret), "'arrivee'", $q('{"lat":45.75,"lng":4.85}'), $q($fmt($arrivee)), $q($fmt($arrivee + 2))]) . ')');
                    $evt->ajouter('(' . implode(',', [$q($uid($e, 11, ++$cpt['evt'])), $q($ent), $q($chauffeur), $q($idTour), $q($idArret), $echec ? "'echec'" : "'fin_sur_place'", $q('{"lat":45.75,"lng":4.85}'), $q($fmt($fin)), $q($fmt($fin + 2))]) . ')');
                }
                $sur += $duree;
                if (!$echec) {
                    // ---- livraison complète (Magasin A à D) ; boutique : dépose simple
                    $idLiv = $uid($e, 12, ++$cpt['liv']);
                    $boutique = $info[$lid][2];
                    [$pid, $pv] = $protos[$e][$boutique ? 'boutique' : 'magasin'];
                    $liv->ajouter('(' . implode(',', [$q($idLiv), $q($ent), $q($idArret), $q($pid), $pv, "'verrouillee'", "'D'", $q('["A","B","C","D"]'), $q($fmt($arrivee)), $q($fmt($fin)), $q('Responsable ' . ($pos % 9 + 1))]) . ')');
                    // périmés (0-4) et lignes BL (1-5), utilisés par les statistiques produits
                    $nbPer = mt_rand(0, 4);
                    $nbBl = mt_rand(1, 5);
                    for ($k = 0; $k < $nbPer + $nbBl; ++$k) {
                        $estPerime = $k < $nbPer;
                        $pidProd = mt_rand(1, $catalogue);
                        $qte = mt_rand(1, 6);
                        $lig->ajouter('(' . implode(',', [$q($uid($e, 13, ++$cpt['lig'])), $q($idLiv), $estPerime ? "'perime'" : "'bl'", $q($uid($e, 7, $pidProd)), $q(sprintf('3%012d', $e * 1000000 + $pidProd)),
                            $q($libellesPerime[$pidProd % 7]), $estPerime ? 'NULL' : $qte + mt_rand(0, 2), $qte, $estPerime ? $q('DLC dépassée') : ($k % 4 === 0 ? $q('Manquant') : 'NULL'), 'NULL', $q($estPerime ? 'scan' : 'preparation'), $k + 1]) . ')');
                    }
                    if ($enRetention) {
                        $r = static fn (string $etape, string $action, string $valeur) => '(' . $q($idLiv) . ',' . $q($etape) . ',' . $q($action) . ',' . $q($valeur) . ')';
                        $rep->ajouter($r('A', 'photo_temp_camion', '{"temperature":3.2}'));
                        $rep->ajouter($r('B', 'photo_temp_vitrine', '{"temperature":4.1}'));
                        $rep->ajouter($r('B', 'saisie_perimes', '{"valide":true,"nb":' . $nbPer . '}'));
                        $rep->ajouter($r('C', 'bl', '{"valide":true,"nb":' . $nbBl . '}'));
                        $rep->ajouter($r('D', 'responsable', '"Responsable ' . ($pos % 9 + 1) . '"'));
                        $photos = [['A', 'photo_temp_camion', 3.2], ['B', 'photo_temp_vitrine', 4.1], ['B', 'photo_vitrine_avant', null], ['B', 'photo_vitrine_apres_retrait', null], ['B', 'photo_cagette_perimes', null], ['C', 'photo_rayon', null]];
                        foreach ($photos as $kp => [$et, $ac, $temp]) {
                            $med2->ajouter('(' . implode(',', [$q($uid($e, 14, ++$cpt['med'])), $q($ent), $q($idLiv), $q($et), $q($ac), "'photo'", $q($med['pool'][$kp % 10]), $n($temp), $q($fmt($arrivee + $kp * 20)), '45.7500000', '4.8500000', $med['taille_photo'], $q($fmt($arrivee + $kp * 20 + 3))]) . ')');
                        }
                        $med2->ajouter('(' . implode(',', [$q($uid($e, 14, ++$cpt['med'])), $q($ent), $q($idLiv), "'D'", "'signature'", "'signature'", $q($med['signature']), 'NULL', $q($fmt($fin - 10)), '45.7500000', '4.8500000', $med['taille_sig'], $q($fmt($fin - 8))]) . ')');
                    }
                }
                $cur = $fin + mt_rand(15, 40) * 60;
                $lignesArrets[] = $duree;
            }
            $fin = $cur + 1200;
            $conduite = mt_rand(5400, 9000);
            $tou->ajouter('(' . implode(',', [$q($idTour), $q($ent), $q($chauffeur), $q($idAff), $q($typeId), $q($t['nom']), "'terminee'", $q($date->format('Y-m-d')), "'05:30:00'", $q($fmt($depart)), $q($fmt($fin)),
                mt_rand(60000, 140000), $conduite, $sur, 0, mt_rand(25000, 30000), mt_rand(60000, 140000)]) . ')');
            if ($avecEvt) {
                $evt->ajouter('(' . implode(',', [$q($uid($e, 11, ++$cpt['evt'])), $q($ent), $q($chauffeur), $q($idTour), 'NULL', "'depart'", $q('{}'), $q($fmt($depart)), $q($fmt($depart + 2))]) . ')');
            }
        }
        // Commit périodique : évite une transaction géante (journal de reprise) sur les gros paliers.
        if (++$jours % 10 === 0) {
            foreach ([$aff, $tou, $arr, $liv, $rep, $lig, $med2, $evt] as $l) {
                $l->vider();
            }
            $pdo->commit();
            $pdo->beginTransaction();
        }
    }
    foreach ([$aff, $tou, $arr, $liv, $rep, $lig, $med2, $evt] as $l) {
        $l->vider();
    }
    // Les tournées doivent exister avant leurs arrêts : l'ordre d'insertion inverse est toléré car foreign_key_checks = 0.

    // ---- affectations à venir : aujourd'hui et 10 jours suivants (jours ouvrés), statut « prévue »
    $nbAffFutures = 0;
    $prepLot = new Lot($pdo, 'INSERT INTO preparations (id, entreprise_id, affectation_id, lieu_id, date, statut, cagettes)', 2000);
    $prepLig = new Lot($pdo, 'INSERT INTO preparation_lignes (id, preparation_id, produit_id, code_barres, libelle, quantite, position)', 3000);
    $cptPrep = 0;
    $cptPl = 0;
    $joursPrep = 0;
    for ($j = 0; $j <= 10; ++$j) {
        $date = $aujourdhui->modify("+{$j} days");
        if (!$jourOuvre($date)) {
            continue;
        }
        ++$joursPrep;
        foreach ($d['chauffeurs'] as $ci => $chauffeur) {
            $typeId = $typesHist[($ci + $j + 7) % count($typesHist)];
            $idAff = $uid($e, 8, ++$cpt['aff']);
            $aff->ajouter('(' . implode(',', [$q($idAff), $q($ent), $q($date->format('Y-m-d')), $q($typeId), $q($chauffeur), "'05:30:00'", "'prevue'"]) . ')');
            ++$nbAffFutures;
            if ($joursPrep <= 5) {
                foreach (array_slice($types[$typeId]['lieux'], 0, 20) as $lid) {
                    $idPrep = $uid($e, 15, ++$cptPrep);
                    $prepLot->ajouter('(' . implode(',', [$q($idPrep), $q($ent), $q($idAff), $q($lid), $q($date->format('Y-m-d')), "'a_preparer'", mt_rand(1, 5)]) . ')');
                    for ($k = 1; $k <= 3; ++$k) {
                        $pp = mt_rand(1, $catalogue);
                        $prepLig->ajouter('(' . implode(',', [$q($uid($e, 16, ++$cptPl)), $q($idPrep), $q($uid($e, 7, $pp)), $q(sprintf('3%012d', $e * 1000000 + $pp)), $q($libellesPerime[$pp % 7]), mt_rand(1, 8), $k]) . ')');
                    }
                }
            }
        }
    }
    foreach ([$aff, $prepLot, $prepLig] as $l) {
        $l->vider();
    }
    $pdo->commit();
    $stats['tournees'] += $cpt['tour'];
    $stats['arrets'] += $cpt['arret'];
    $stats['livraisons'] += $cpt['liv'];
    $stats['lignes'] += $cpt['lig'];
    $stats['evenements'] += $cpt['evt'];
    $stats['medias'] += $cpt['med'];
    $stats['reponses'] += $rep->total;
    fwrite(STDERR, sprintf("[%5.0fs] entreprise %d : %d tournées, %d arrêts, %d livraisons\n", microtime(true) - $t0, $e, $cpt['tour'], $cpt['arret'], $cpt['liv']));
}

$pdo->exec('SET GLOBAL innodb_flush_log_at_trx_commit = 1');
$pdo->exec('SET unique_checks = 1, foreign_key_checks = 1');
foreach (['utilisateurs', 'lieux', 'tournees', 'arrets', 'livraisons', 'livraison_lignes', 'medias', 'evenements', 'affectations', 'produits'] as $tbl) {
    $pdo->query("ANALYZE TABLE {$tbl}")->fetchAll();
}
echo json_encode(['ok' => true, 'palier' => $palier, 'multi' => $multi, 'duree_s' => round(microtime(true) - $t0, 1), 'volumes' => $stats,
    'comptes' => ['admin' => 'admin@principale.stress', 'chauffeur' => 'chauffeurNNN@principale.stress', 'multi' => 'admin@eNN.stress (NN 02-21)', 'motdepasse' => MDP]], JSON_UNESCAPED_UNICODE) . PHP_EOL;
