<?php
declare(strict_types=1);

/**
 * Fixture générique pour les suites Playwright des 8 types de livraison (lots 3, 4 et 6).
 * Lance une base `prime_logistics_test` migrée (001..032), crée une entreprise « frais »
 * avec l'activité demandée en argument CLI, des données réalistes (point, tournée, arrêt,
 * unités/produits/livraison verrouillée + signature PNG), un serveur PHP dédié, et écrit
 * une ligne JSON sur stdout puis attend EOF sur stdin.
 */
require_once __DIR__ . '/activite-banc.php';

$activite = $argv[1] ?? 'produits_frais';
$port = isset($argv[2]) ? (int) $argv[2] : 8071;

$banc = new Banc('e2e-' . preg_replace('/[^a-z0-9]/', '', $activite), $port);
$banc->demarrer();

$activiteInit = $activite === 'personnalise' ? '' : $activite;
$ctx = creerContexteActivite($banc, ucfirst($activite), $activiteInit, 'frais');
$a = $ctx['a'];
$saAdmin = $ctx['sa_admin'];
$saC1 = $ctx['sa_c1'];

// Personnalisé : crée et publie d'abord un déroulé S2 valide
if ($activite === 'personnalise') {
    $rCr = $banc->api('deroule.creer', ['modele' => 'depose', 'remplacer' => false], $saAdmin);
    $rev = $rCr['data']['revision'] ?? 1;
    $contenu = $rCr['data']['brouillon'] ?? [];
    $contenu['mots']['unite'] = ['singulier' => 'caisse', 'pluriel' => 'caisses', 'genre' => 'f'];
    $contenu['deroules']['magasin'] = [
        [
            'id' => 'e1', 'nom' => 'Contrôle',
            'blocs' => [
                ['id' => 'ok', 'type' => 'choix', 'libelle' => 'Livraison conforme ?', 'obligatoire' => true, 'visible_fiche' => true, 'reglages' => ['options' => [['id' => 'o1', 'label' => 'Oui'], ['id' => 'o2', 'label' => 'Non']]]],
                ['id' => 'raison', 'type' => 'texte', 'libelle' => 'Raison', 'obligatoire' => true, 'visible_fiche' => true, 'si' => ['bloc_id' => 'ok', 'valeurs' => ['o2']], 'reglages' => (object) []],
            ],
        ],
        [
            'id' => 'e2', 'nom' => 'Fin',
            'blocs' => [
                ['id' => 'resume', 'type' => 'resume', 'libelle' => 'Résumé', 'obligatoire' => false, 'visible_fiche' => true, 'reglages' => (object) []],
                ['id' => 'nom', 'type' => 'texte', 'libelle' => 'Signataire', 'obligatoire' => false, 'visible_fiche' => true, 'reglages' => (object) []],
                ['id' => 'signature', 'type' => 'signature', 'libelle' => 'Signature', 'obligatoire' => false, 'visible_fiche' => true, 'reglages' => ['libelle_nom' => 'Signataire']],
            ],
        ],
    ];
    $rSv = $banc->api('deroule.enregistrer', ['revision' => $rev, 'contenu' => $contenu], $saAdmin);
    $rev = $rSv['data']['revision'] ?? $rev;
    $banc->api('deroule.publier', ['revision' => $rev, 'note' => 'v1'], $saAdmin);
    $banc->api('activite.choisir', ['activite' => 'personnalise'], $saAdmin);
}

$t1 = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Client Principal ' . $activite, 'magasin', null, 'terminee', 'fait', 'Tournée ' . $activite);
$t2 = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Client Échec ' . $activite, 'boutique', null, 'en_cours', 'echec', 'Tournée ' . $activite . ' 2');
$banc->sql('UPDATE tournees SET activite = ? WHERE id IN (?, ?)', [$activite, $t1['tourId'], $t2['tourId']]);
$banc->sql("UPDATE arrets SET motif_echec = 'Absent', note = 'Rideau fermé' WHERE id = ?", [$t2['arretId']]);

$cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
$proto = $cfg['protocoles']['magasin'] ?? $cfg['protocoles']['boutique'] ?? null;
$protoId = (string) ($proto['id'] ?? '');
$def = is_array($proto['definition'] ?? null) ? $proto['definition'] : [];
$etapes = array_column($def['etapes'] ?? [], 'code');
$maintenant = date('Y-m-d\TH:i:s\Z');

// Données métier selon l'activité
$uniteId = null;
$uniteCode = null;
$prodId = null;
$lignes = [];
$unitesPayload = [];

if (in_array($activite, ['produits_frais', 'depose', 'chr'], true)) {
    $prodId = uuid();
    $banc->api('produits.save', ['id' => $prodId, 'code_barres' => '3760099999991', 'libelle' => 'Article Test ' . $activite], $saAdmin);
    $lignes = [['type' => 'bl', 'produit_id' => $prodId, 'code_barres' => '3760099999991', 'libelle' => 'Article Test ' . $activite, 'qte_initiale' => 5, 'qte_finale' => 4, 'motif' => 'Produit manquant', 'source' => 'ajout']];
}
if ($activite === 'colis') {
    $uniteCode = 'PL-E2E-0001';
    $rU = $banc->api('unites.save', ['code' => $uniteCode, 'lieu_id' => $t1['lieuId'], 'date' => $t1['date'], 'libelle' => 'Carton standard', 'poids_g' => 1200], $saAdmin);
    $uniteId = (string) ($rU['data']['unite']['id'] ?? $rU['data']['id'] ?? '');
    $unitesPayload = [['id' => $uniteId, 'code' => $uniteCode, 'statut' => 'livre']];
}
if ($activite === 'pharmacie') {
    $uniteCode = 'BAC-E2E-01';
    $rU = $banc->api('unites.save', ['code' => $uniteCode, 'lieu_id' => $t1['lieuId'], 'date' => $t1['date'], 'libelle' => 'Vaccins', 'zone' => 'froid', 'surveille' => false], $saAdmin);
    $uniteId = (string) ($rU['data']['unite']['id'] ?? $rU['data']['id'] ?? '');
    $unitesPayload = [['id' => $uniteId, 'code' => $uniteCode, 'statut' => 'livre']];
}
if ($activite === 'palettes') {
    $uniteCode = '334123456789012345';
    $rU = $banc->api('unites.save', ['code' => $uniteCode, 'lieu_id' => $t1['lieuId'], 'date' => $t1['date'], 'libelle' => 'Palette Europe', 'poids_g' => 420000], $saAdmin);
    $uniteId = (string) ($rU['data']['unite']['id'] ?? $rU['data']['id'] ?? '');
    $unitesPayload = [['id' => $uniteId, 'code' => $uniteCode, 'statut' => 'livre']];
}
if ($activite === 'collecte') {
    $banc->api('demandes.save', [
        'date' => $t1['date'],
        'lieu_id' => $t1['lieuId'],
        'creneau_debut' => '09:00',
        'creneau_fin' => '11:00',
        'email' => 'exp@e2e.test',
        'unites' => [['libelle' => 'Carton collecte', 'poids_g' => 12750, 'quantite' => 1]],
    ], $saAdmin);
    $row = $banc->pdo->query("SELECT id, code FROM unites WHERE entreprise_id = '{$a['id']}' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
    if ($row) {
        $banc->sql('UPDATE unites SET tournee_id = ?, arret_id = ? WHERE entreprise_id = ?', [$t1['tourId'], $t1['arretId'], $a['id']]);
        $uniteId = (string) $row['id'];
        $uniteCode = (string) $row['code'];
        $unitesPayload = [['id' => $uniteId, 'code' => $uniteCode, 'statut' => 'collecte', 'arret_id' => $t1['arretId'], 'statut_le' => $maintenant]];
    }
}

// Crée une livraison verrouillée réelle + signature PNG
$rep = [];
$medias = [];
$sigId = uuid();
foreach ($def['etapes'] ?? [] as $et) {
    $ec = (string) $et['code'];
    foreach ($et['actions'] ?? [] as $ac) {
        $c = (string) $ac['code'];
        $b = (string) ($ac['bloc'] ?? '');
        if ($b === 'photo') {
            $pid = uuid();
            $rep[$ec][$c] = ['media_id' => $pid, 'pris_le' => $maintenant];
            $medias[] = ['id' => $pid, 'etape' => $ec, 'action' => $c, 'type' => 'photo', 'pris_le' => $maintenant];
        } elseif ($b === 'mesure') {
            $pid = uuid();
            $val = str_contains($c, 'surgele') ? -19.0 : 4.0;
            $rep[$ec][$c] = ['valeur' => $val, 'pris_le' => $maintenant, 'media_id' => $pid];
            $medias[] = ['id' => $pid, 'etape' => $ec, 'action' => $c, 'type' => 'photo', 'pris_le' => $maintenant];
        } elseif ($b === 'liste_bl_modifiable') {
            $rep[$ec][$c] = ['fait' => true, 'lignes' => []];
        } elseif ($b === 'saisie_lignes') {
            $rep[$ec][$c] = ['aucun' => true, 'lignes' => []];
        } elseif ($b === 'scan_unites' && $uniteId) {
            $rep[$ec][$c] = ['faits' => [$uniteId]];
        } elseif ($b === 'compteur_liste') {
            $rep[$ec][$c] = ['lignes' => ['fut_30' => ['livre' => 2, 'repris' => 1]]];
        } elseif ($b === 'choix' && empty($ac['si'])) {
            $opts = $ac['options'] ?? [];
            $codeOpt = is_array($opts[0] ?? null) ? (string) ($opts[0]['code'] ?? $opts[0]['valeur'] ?? '') : (string) ($opts[0] ?? '');
            if ($activite === 'personnalise' && $c === 'ok') {
                $codeOpt = 'non';
            }
            if ($codeOpt !== '') {
                $rep[$ec][$c] = ['valeur' => $codeOpt];
            }
        } elseif ($b === 'texte') {
            if ($c === 'email') {
                $rep[$ec][$c] = ['texte' => 'exp@e2e.test'];
            } elseif ($c === 'defaut') {
                $rep[$ec][$c] = ['texte' => $uniteCode ? "{$uniteCode} :" : ''];
            } elseif ($c === 'raison') {
                $rep[$ec][$c] = ['texte' => 'Carton ouvert à la réception'];
            } else {
                $rep[$ec][$c] = ['texte' => 'M. Réception'];
            }
        } elseif ($b === 'signature') {
            $rep[$ec][$c] = ['media_id' => $sigId, 'pris_le' => $maintenant];
            $medias[] = ['id' => $sigId, 'etape' => $ec, 'action' => $c, 'type' => 'signature', 'pris_le' => $maintenant];
        }
    }
}

$livId = uuid();
$payload = [
    'id' => $livId,
    'arret_id' => $t1['arretId'],
    'protocole_id' => $protoId,
    'etape_courante' => (string) end($etapes),
    'etapes_validees' => $etapes,
    'ouverte_le' => $maintenant,
    'verrouille_le' => $maintenant,
    'responsable_nom' => 'M. Réception',
    'reponses' => $rep,
    'medias' => $medias,
    'lignes' => $lignes,
    'unites' => $unitesPayload,
];
$rEnr = $banc->api('livraison.enregistrer', $payload + ['statut' => 'en_cours'], $saC1);
$rLock = $banc->api('livraison.verrouiller', $payload, $saC1);
if ($rLock['status'] === 200) {
    uploaderMedia($banc, $saC1, $sigId, pngMinimal());
}

$sortie = [
    'url' => 'http://127.0.0.1:' . $port . '/',
    'activite' => $activite,
    'entreprise_id' => $a['id'],
    'admin' => $a['comptes']['admin'],
    'chauffeur' => $a['comptes']['c1'],
    'tournee_id' => $t1['tourId'],
    'arret_id' => $t1['arretId'],
    'arret_echec_id' => $t2['arretId'],
    'livraison_id' => $livId,
    'lock_status' => $rLock['status'],
    'lock_raw' => $rLock['status'] === 200 ? '' : $rLock['raw'],
    'enr_status' => $rEnr['status'],
    'unite_code' => $uniteCode,
    'bordereau_id' => $activite === 'collecte' ? (string) ($banc->un('SELECT id FROM bordereaux WHERE livraison_id = ?', [$livId]) ?? '') : '',
];

echo json_encode($sortie) . "\n";
flush();
fgets(STDIN);
