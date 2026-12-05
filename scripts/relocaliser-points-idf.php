<?php
declare(strict_types=1);

/**
 * Remplace l'adresse (et la position) de chaque point enregistré par une vraie adresse
 * de Paris ou d'Île-de-France, localisée par la Géoplateforme IGN (gratuite, sans clé).
 * Les noms des points, leur type, enseigne, créneaux et tournées types ne changent pas.
 *
 * Usage (ligne de commande uniquement) :
 *   php scripts/relocaliser-points-idf.php                 → simulation : affiche ce qui changerait
 *   php scripts/relocaliser-points-idf.php --appliquer     → sauvegarde puis modifie la base
 *   php scripts/relocaliser-points-idf.php --appliquer --depot="1 rue de la Tour, 94150 Rungis"
 *                                                          → déplace aussi le dépôt de l'entreprise
 *   php scripts/relocaliser-points-idf.php --restaurer=storage/backups/lieux-AAAAMMJJ-HHMMSS.json
 *                                                          → remet les adresses d'avant
 *
 * Avant toute modification, une sauvegarde JSON (adresses + positions + dépôt) est écrite
 * dans storage/backups/. Les tournées déjà enregistrées (historique) gardent leurs adresses.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    fwrite(STDERR, "config/config.php absent.\n");
    exit(1);
}
$config = require $configPath;
if (!Database::available($config)) {
    fwrite(STDERR, "Bloc `db` absent dans config/config.php : aucune base à modifier.\n");
    exit(1);
}

$options = getopt('', ['appliquer', 'depot:', 'restaurer:']);
$appliquer = array_key_exists('appliquer', $options);
$pdo = Database::get($config);
$backupDir = __DIR__ . '/../storage/backups';

// ---------------------------------------------------------------- restauration ---
if (isset($options['restaurer'])) {
    $fichier = (string) $options['restaurer'];
    $data = is_file($fichier) ? json_decode((string) file_get_contents($fichier), true) : null;
    if (!is_array($data) || !is_array($data['lieux'] ?? null)) {
        fwrite(STDERR, "Sauvegarde illisible : {$fichier}\n");
        exit(1);
    }
    $pdo->beginTransaction();
    $maj = $pdo->prepare('UPDATE lieux SET adresse = ?, lat = ?, lng = ?, mis_a_jour_le = NOW() WHERE id = ? AND entreprise_id = ?');
    foreach ($data['lieux'] as $l) {
        $maj->execute([$l['adresse'], $l['lat'], $l['lng'], $l['id'], $l['entreprise_id']]);
    }
    foreach ($data['entreprises'] ?? [] as $e) {
        $pdo->prepare('UPDATE entreprises SET depot_label = ?, depot_lat = ?, depot_lng = ? WHERE id = ?')
            ->execute([$e['depot_label'], $e['depot_lat'], $e['depot_lng'], $e['id']]);
    }
    $pdo->commit();
    echo count($data['lieux']) . " point(s) remis comme avant.\n";
    exit(0);
}

// ---------------------------------------------------------------- adresses ---
// Vraies voies de Paris et de la petite couronne ; la position et le libellé officiel
// viennent de la Géoplateforme IGN au moment de l'exécution.
$adresses = [
    '52 rue de Rivoli, 75001 Paris', '10 rue Montorgueil, 75001 Paris', '25 rue Réaumur, 75002 Paris',
    '30 rue de Bretagne, 75003 Paris', '15 rue Saint-Antoine, 75004 Paris', '40 rue Mouffetard, 75005 Paris',
    '120 boulevard Saint-Germain, 75006 Paris', '75 rue de Rennes, 75006 Paris', '20 rue Cler, 75007 Paris',
    '90 rue du Faubourg Saint-Honoré, 75008 Paris', '35 rue des Martyrs, 75009 Paris', '60 rue du Faubourg Saint-Denis, 75010 Paris',
    '110 rue Oberkampf, 75011 Paris', '45 boulevard Voltaire, 75011 Paris', '80 avenue Daumesnil, 75012 Paris',
    '150 avenue d\'Italie, 75013 Paris', '30 rue Daguerre, 75014 Paris', '100 rue du Commerce, 75015 Paris',
    '200 rue de Vaugirard, 75015 Paris', '70 rue de Passy, 75016 Paris', '50 rue de Lévis, 75017 Paris',
    '80 rue Ordener, 75018 Paris', '20 rue des Abbesses, 75018 Paris', '60 rue de Belleville, 75019 Paris',
    '90 avenue Gambetta, 75020 Paris', '120 rue de Bagnolet, 75020 Paris',
    '50 avenue Charles de Gaulle, 92200 Neuilly-sur-Seine', '30 rue de Paris, 92100 Boulogne-Billancourt',
    '80 avenue Jean Jaurès, 92120 Montrouge', '20 rue Gabriel Péri, 92240 Malakoff', '40 rue Pierre Brossolette, 92300 Levallois-Perret',
    '60 boulevard Jean Jaurès, 92110 Clichy', '25 rue Victor Hugo, 92400 Courbevoie', '15 rue Paul Vaillant Couturier, 92300 Levallois-Perret',
    '45 avenue de la République, 92320 Châtillon', '10 rue de la République, 92150 Suresnes', '35 avenue Pierre Larousse, 92240 Malakoff',
    '70 rue de Paris, 93100 Montreuil', '30 avenue de la République, 93300 Aubervilliers', '50 rue Gabriel Péri, 93200 Saint-Denis',
    '20 avenue Jean Lolive, 93500 Pantin', '40 rue du Général Leclerc, 93110 Rosny-sous-Bois', '25 avenue Gallieni, 93170 Bagnolet',
    '60 avenue du Général de Gaulle, 94300 Vincennes', '30 rue de Fontenay, 94300 Vincennes', '80 avenue de Paris, 94800 Villejuif',
    '20 rue Jean Jaurès, 94200 Ivry-sur-Seine', '45 avenue du Général Leclerc, 94700 Maisons-Alfort', '35 rue de la République, 94220 Charenton-le-Pont',
    '15 Grande Rue Charles de Gaulle, 94130 Nogent-sur-Marne', '70 avenue Gabriel Péri, 94110 Arcueil', '25 avenue de la Division Leclerc, 94230 Cachan',
    '40 rue de Paris, 95100 Argenteuil', '20 avenue de Paris, 78000 Versailles', '30 rue de la Paroisse, 78000 Versailles',
    '15 rue au Pain, 78100 Saint-Germain-en-Laye', '50 boulevard Gambetta, 77000 Melun', '25 rue du Général de Gaulle, 91300 Massy',
    '40 Grande Rue, 92310 Sèvres', '30 avenue du Maréchal Foch, 78400 Chatou',
];

/** Géoplateforme IGN : meilleure proposition (libellé officiel + position), ou null. */
function geocoderIgn(string $adresse): ?array
{
    $url = 'https://data.geopf.fr/geocodage/search?limit=1&q=' . rawurlencode($adresse);
    $corps = null;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_USERAGENT => 'PrimeLogistics/1.3 (script relocalisation)']);
        $corps = curl_exec($ch);
        curl_close($ch);
    } else {
        $corps = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 10, 'header' => "User-Agent: PrimeLogistics/1.3\r\n"]]));
    }
    $data = is_string($corps) ? json_decode($corps, true) : null;
    $f = $data['features'][0] ?? null;
    if (!is_array($f)) {
        return null;
    }
    $score = (float) ($f['properties']['score'] ?? 0);
    $coords = $f['geometry']['coordinates'] ?? null;
    $cp = (string) ($f['properties']['postcode'] ?? '');
    // Paris et Île-de-France uniquement (75, 77, 78, 91, 92, 93, 94, 95), proposition fiable.
    if ($score < 0.5 || !is_array($coords) || !preg_match('/^(75|77|78|91|92|93|94|95)/', $cp)) {
        return null;
    }

    return [
        'label' => (string) ($f['properties']['label'] ?? $adresse),
        'lat' => (float) $coords[1],
        'lng' => (float) $coords[0],
    ];
}

$lieux = $pdo->query('SELECT id, entreprise_id, nom, adresse, lat, lng FROM lieux ORDER BY entreprise_id, nom')->fetchAll();
if ($lieux === []) {
    echo "Aucun point enregistré : rien à faire.\n";
    exit(0);
}

echo count($lieux) . " point(s) à relocaliser en Île-de-France. Localisation des adresses…\n";
$localisees = [];
foreach ($adresses as $adresse) {
    if (count($localisees) >= count($lieux)) {
        break;
    }
    $geo = geocoderIgn($adresse);
    if ($geo === null) {
        echo "  (ignorée, introuvable) {$adresse}\n";
    } else {
        $localisees[] = $geo;
    }
    usleep(150000); // courtoisie envers le service public
}
if ($localisees === []) {
    fwrite(STDERR, "Aucune adresse localisée : vérifiez la connexion internet du serveur.\n");
    exit(1);
}

$plan = [];
foreach ($lieux as $i => $lieu) {
    $plan[] = ['lieu' => $lieu, 'nouvelle' => $localisees[$i % count($localisees)]];
}
foreach ($plan as ['lieu' => $l, 'nouvelle' => $n]) {
    printf("  %-28s %s\n  %-28s → %s\n", mb_substr((string) $l['nom'], 0, 28), (string) $l['adresse'], '', $n['label']);
}

$depot = null;
if (isset($options['depot'])) {
    $depot = geocoderIgn((string) $options['depot']);
    if ($depot === null) {
        fwrite(STDERR, "Adresse du dépôt introuvable en Île-de-France : " . $options['depot'] . "\n");
        exit(1);
    }
    echo "  Dépôt → {$depot['label']}\n";
}

if (!$appliquer) {
    echo "\nSimulation uniquement : rien n'a été modifié. Relancez avec --appliquer pour enregistrer.\n";
    exit(0);
}

// Sauvegarde avant modification.
if (!is_dir($backupDir) && !mkdir($backupDir, 0775, true) && !is_dir($backupDir)) {
    fwrite(STDERR, "Impossible de créer {$backupDir} : modification annulée.\n");
    exit(1);
}
$fichier = $backupDir . '/lieux-' . date('Ymd-His') . '.json';
$entreprises = $pdo->query('SELECT id, depot_label, depot_lat, depot_lng FROM entreprises')->fetchAll();
if (file_put_contents($fichier, json_encode(['lieux' => $lieux, 'entreprises' => $entreprises], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)) === false) {
    fwrite(STDERR, "Sauvegarde impossible : modification annulée.\n");
    exit(1);
}

$pdo->beginTransaction();
$maj = $pdo->prepare('UPDATE lieux SET adresse = ?, lat = ?, lng = ?, mis_a_jour_le = NOW() WHERE id = ? AND entreprise_id = ?');
foreach ($plan as ['lieu' => $l, 'nouvelle' => $n]) {
    $maj->execute([$n['label'], $n['lat'], $n['lng'], $l['id'], $l['entreprise_id']]);
}
if ($depot !== null) {
    $pdo->prepare('UPDATE entreprises SET depot_label = ?, depot_lat = ?, depot_lng = ?')
        ->execute([$depot['label'], $depot['lat'], $depot['lng']]);
}
$pdo->commit();

echo "\n" . count($plan) . " point(s) relocalisé(s)" . ($depot !== null ? ' et dépôt déplacé' : '') . ".\n";
echo "Sauvegarde : {$fichier}\n";
echo "Pour revenir en arrière : php scripts/relocaliser-points-idf.php --restaurer=\"{$fichier}\"\n";
