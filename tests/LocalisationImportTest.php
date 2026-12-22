<?php
declare(strict_types=1);

/** V1.6.1 — classement des adresses importées, géocodeurs simulés (aucun appel réel). */

use PrimeLogistics\Services\LocalisationImportService;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use PrimeLogistics\Support\HttpMultiClientInterface;

require __DIR__ . '/../src/bootstrap.php';

$checks = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$checks, &$failures): void {
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
    }
};

$f = static fn (string $type, string $numero, string $rue, string $cp, string $ville, float $lat, float $lng, float $score): array => [
    'geometry' => ['coordinates' => [$lng, $lat]],
    'properties' => array_filter(['type' => $type, 'housenumber' => $numero, 'street' => $rue, 'name' => $rue !== '' ? trim("$numero $rue") : $ville, 'postcode' => $cp, 'city' => $ville, 'score' => $score], static fn ($v): bool => $v !== ''),
];
$crimee = $f('housenumber', '198', 'Rue de Crimée', '75019', 'Paris', 48.8920, 2.3700, 0.98);
$autre = $f('housenumber', '12', 'Rue de Crimée', '75019', 'Paris', 48.8850, 2.3800, 0.70);

$lancer = static function (array $ign, array $lignes, bool $panne = false): array {
    $multi = new class($ign, $panne) implements HttpMultiClientInterface {
        public function __construct(private array $ign, private bool $panne)
        {
        }

        public function getMany(array $requests): array
        {
            $sortie = [];
            foreach ($requests as $cle => $requete) {
                $estIgn = str_contains((string) $requete['url'], 'geopf');
                $sortie[$cle] = $this->panne
                    ? ['status' => 429, 'body' => '']
                    : ['status' => 200, 'body' => json_encode(['features' => $estIgn ? $this->ign : []])];
            }

            return $sortie;
        }
    };
    $http = new class implements HttpClientInterface {
        public function get(string $url, array $headers = [], int $timeout = 10): array
        {
            return ['status' => 500, 'body' => '', 'headers' => []];
        }

        public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
        {
            return ['status' => 500, 'body' => '', 'headers' => []];
        }
    };
    $dir = sys_get_temp_dir() . '/pl-loc-' . bin2hex(random_bytes(6));
    $service = new LocalisationImportService($multi, $http, new FileCache($dir), new GlobalThrottle($dir), []);

    return $service->localiser($lignes);
};
$ligne = static fn (string $adresse, ?float $lat = null, ?float $lng = null): array => ['cle' => '0', 'adresse' => $adresse, 'lat' => $lat, 'lng' => $lng];
$adresse = '198 Rue de Crimée 75019 Paris';

$r = $lancer([$autre, $crimee], [$ligne($adresse)])[0];
$check('exact parmi plusieurs résultats → trouvee', $r['statut'] === 'trouvee' && abs($r['position']['lat'] - 48.8920) < 1e-6, json_encode($r, JSON_UNESCAPED_UNICODE));
$r = $lancer([$f('street', '', 'Rue de Crimée', '75019', 'Paris', 48.89, 2.37, 0.6)], [$ligne($adresse)])[0];
$check('rue seule → douteuse/rue', $r['statut'] === 'douteuse' && $r['precision'] === 'rue');
$r = $lancer([$f('housenumber', '198', 'Rue de Crimée', '69001', 'Lyon', 45.76, 4.83, 0.9)], [$ligne($adresse)])[0];
$check('autre département jamais proposé', $r['statut'] === 'introuvable' && $r['options'] === [], json_encode($r));
$r = $lancer([$f('municipality', '', '', '75019', 'Paris', 48.88, 2.38, 0.5)], [$ligne($adresse)])[0];
$check('ville seule → douteuse/ville', $r['statut'] === 'douteuse' && $r['precision'] === 'ville', json_encode($r));
$check('aucun résultat → introuvable', $lancer([], [$ligne($adresse)])[0]['statut'] === 'introuvable');
$check('panne → erreur, jamais introuvable', $lancer([], [$ligne($adresse)], true)[0]['statut'] === 'erreur');
$r = $lancer([$f('housenumber', '198', 'Rue de Crimée', '75116', 'Paris', 48.89, 2.37, 0.9)], [$ligne('198 r. de Crimee 75016 Paris')])[0];
$check('75016/75116, abréviation et accents', $r['statut'] === 'trouvee', json_encode($r));

$r = $lancer([$crimee], [$ligne($adresse, 48.8921, 2.3701)])[0];
$check('fichier proche : coordonnées du fichier', $r['statut'] === 'trouvee' && $r['position']['lat'] === 48.8921);
$r = $lancer([$crimee], [$ligne($adresse, 48.9020, 2.3700)])[0];
$check('fichier à plus de 300 m → douteuse, deux positions', $r['statut'] === 'douteuse' && count($r['options']) === 2 && str_contains($r['raison'], 'km'), json_encode($r, JSON_UNESCAPED_UNICODE));
$r = $lancer([], [$ligne($adresse, 48.8921, 2.3701)], true)[0];
$check('panne avec coordonnées → trouvee', $r['statut'] === 'trouvee' && $r['position']['lat'] === 48.8921);

echo "{$checks} assertion(s), {$failures} échec(s)." . PHP_EOL;
exit($failures === 0 ? 0 : 1);
