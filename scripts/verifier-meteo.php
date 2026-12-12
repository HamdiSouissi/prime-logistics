<?php
declare(strict_types=1);

/**
 * Diagnostic CLI de la météo du dépôt (OpenWeatherMap).
 * Usage : php scripts/verifier-meteo.php
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Ligne de commande uniquement.\n");
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Services\MeteoService;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Support\HttpClient;

$cle = trim((string) Config::get('meteo.openweathermap_key', ''));
if ($cle === '') {
    echo "Clé OpenWeatherMap : absente\n";
} else {
    echo 'Clé OpenWeatherMap : présente (' . strlen($cle) . " caractères)\n";
}

$premierDepot = null;
try {
    $pdo = Database::get(Config::all());
    $rows = $pdo->query('SELECT nom, depot_lat, depot_lng FROM entreprises ORDER BY nom')->fetchAll(PDO::FETCH_ASSOC);
    if ($rows === []) {
        echo "Entreprises : aucune en base.\n";
    } else {
        echo "Entreprises :\n";
        foreach ($rows as $row) {
            $nom = (string) ($row['nom'] ?? 'Sans nom');
            $lat = isset($row['depot_lat']) && is_numeric($row['depot_lat']) ? (float) $row['depot_lat'] : null;
            $lng = isset($row['depot_lng']) && is_numeric($row['depot_lng']) ? (float) $row['depot_lng'] : null;
            $regle = $lat !== null && $lng !== null && is_finite($lat) && is_finite($lng);
            echo '- ' . $nom . ' : dépôt ' . ($regle ? 'réglé' : 'non réglé') . "\n";
            if ($regle && $premierDepot === null) {
                $premierDepot = ['lat' => $lat, 'lng' => $lng];
            }
        }
    }
} catch (Throwable $erreur) {
    echo 'Base inaccessible : ' . $erreur->getMessage() . "\n";
}

if ($cle !== '' && $premierDepot !== null) {
    $query = http_build_query([
        'lat' => $premierDepot['lat'],
        'lon' => $premierDepot['lng'],
        'units' => 'metric',
        'lang' => 'fr',
        'appid' => $cle,
    ]);
    $url = 'https://api.openweathermap.org/data/2.5/weather?' . $query;
    $raison = null;
    try {
        $rep = (new HttpClient())->get($url, [], 4);
        $statut = (int) ($rep['status'] ?? 0);
        if ($statut !== 200) {
            $raison = MeteoService::raisonDepuisStatut($statut);
            echo "Appel direct OpenWeatherMap : HTTP {$statut} — raison : {$raison}\n";
        } else {
            $data = json_decode((string) ($rep['body'] ?? ''), true);
            $temp = $data['main']['temp'] ?? null;
            $code = $data['weather'][0]['id'] ?? null;
            if (!is_array($data) || !is_numeric($temp) || !is_numeric($code)) {
                $raison = 'reponse_invalide';
                echo "Appel direct OpenWeatherMap : HTTP 200 — raison : reponse_invalide\n";
            } else {
                $tempArrondie = (int) round((float) $temp);
                $desc = trim((string) ($data['weather'][0]['description'] ?? ''));
                echo "Appel direct OpenWeatherMap : HTTP 200 — OK : {$tempArrondie}°C" . ($desc !== '' ? " ({$desc})" : '') . "\n";
            }
        }
    } catch (Throwable $erreur) {
        $raison = 'reseau';
        $msg = MeteoService::nettoyerMessage($erreur->getMessage());
        echo "Appel direct OpenWeatherMap : échec — raison : reseau\n";
        if ($msg !== '') {
            echo "Erreur : {$msg}\n";
        }
        echo "Vérifiez les certificats SSL de PHP (curl.cainfo / openssl.cafile dans php.ini).\n";
    }

    if ($raison === 'cle_refusee') {
        echo "Une clé neuve peut prendre jusqu'à 2 h à être activée par OpenWeatherMap.\n";
    }
}

$cacheDir = dirname(__DIR__) . '/storage/cache/meteo';
$supprimes = 0;
if (is_dir($cacheDir)) {
    foreach (glob($cacheDir . '/*') ?: [] as $fichier) {
        if (is_file($fichier) && @unlink($fichier)) {
            $supprimes++;
        }
    }
}
echo "Cache météo vidé ({$supprimes} fichier(s) supprimé(s)).\n";
