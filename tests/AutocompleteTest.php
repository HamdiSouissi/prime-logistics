<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\PhotonClient;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;

/** Transport factice : aucune requête réseau, trace des URL et des en-têtes. */
final class FakePhotonHttpClient implements HttpClientInterface
{
    /** @var list<string> */
    public array $urls = [];

    /** @var list<array<string, string>> */
    public array $headers = [];

    public function __construct(
        private readonly int $status = 200,
        private readonly ?string $body = null
    ) {
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->urls[] = $url;
        $this->headers[] = $headers;

        if ($this->body !== null) {
            return ['status' => $this->status, 'body' => $this->body, 'headers' => []];
        }

        $features = [];
        for ($index = 1; $index <= 7; $index++) {
            $features[] = [
                'type' => 'Feature',
                'geometry' => ['coordinates' => [4.835 + $index / 1000, 45.764]],
                'properties' => [
                    'osm_id' => 1000 + $index,
                    'type' => 'house',
                    'housenumber' => (string) $index,
                    'street' => 'Rue de la République',
                    'postcode' => '69002',
                    'city' => 'Lyon',
                ],
            ];
        }

        return ['status' => $this->status, 'body' => json_encode(['features' => $features]), 'headers' => []];
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel POST inattendu pendant l’autocomplétion.');
    }
}

$failures = [];
$assertions = 0;

$check = static function (string $name, bool $passed, string $detail = '') use (&$failures, &$assertions): void {
    $assertions++;
    if ($passed) {
        printf("OK   %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
        return;
    }
    $failures[] = $name . ($detail !== '' ? ' — ' . $detail : '');
    printf("ÉCHEC %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
};

$temporary = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-autocomplete-' . bin2hex(random_bytes(4));
$config = [
    'base_url' => 'https://photon.test',
    'user_agent' => 'PrimeLogisticsTest/1.0',
    'language' => 'fr',
    'limit' => 5,
    'cache_ttl' => 60,
    'global_min_interval_s' => 0.0,
    'timeout' => 5,
];

$makeClient = static function (HttpClientInterface $http, string $suffix) use ($temporary, $config): PhotonClient {
    return new PhotonClient(
        $http,
        new FileCache($temporary . DIRECTORY_SEPARATOR . 'cache-' . $suffix),
        new GlobalThrottle($temporary . DIRECTORY_SEPARATOR . 'throttle-' . $suffix),
        $config
    );
};

$http = new FakePhotonHttpClient();
$client = $makeClient($http, 'main');
$result = $client->search('  rue   de la paix  ', ['lat' => 45.764, 'lng' => 4.835]);

$check('recherche renvoie un résultat non mis en cache', $result['cached'] === false);
$check('cinq suggestions maximum', count($result['results']) === 5);
$check('URL Photon avec langue et limite', str_contains($http->urls[0], '/api/?') && str_contains($http->urls[0], 'lang=fr') && str_contains($http->urls[0], 'limit=5'));
$check('requête normalisée sans espaces doubles', str_contains($http->urls[0], 'q=rue%20de%20la%20paix'));
$check('biais géographique transmis', str_contains($http->urls[0], 'lat=45.764') && str_contains($http->urls[0], 'lon=4.835'));
$check('User-Agent identifié', ($http->headers[0][0] ?? '') === 'User-Agent: PrimeLogisticsTest/1.0');
$check('libellé court et ligne secondaire', ($result['results'][0]['label'] ?? '') === '1 Rue de la République' && ($result['results'][0]['secondary'] ?? '') === '69002 Lyon');
$check('coordonnées converties depuis Photon', abs(($result['results'][0]['lat'] ?? 0) - 45.764) < 0.001 && ($result['results'][0]['lng'] ?? 0) > 4.835);

$again = $client->search('rue de la paix', ['lat' => 45.764, 'lng' => 4.835]);
$check('cache servi sans nouvel appel', $again['cached'] === true && count($http->urls) === 1);

$otherZone = $client->search('rue de la paix', ['lat' => 44.0, 'lng' => 5.0]);
$check('zone différente invalide le cache', $otherZone['cached'] === false && count($http->urls) === 2);

$emptyHttp = new FakePhotonHttpClient(200, json_encode(['features' => []]));
$emptyClient = $makeClient($emptyHttp, 'empty');
$empty = $emptyClient->search('aucun resultat', null);
$check('aucun résultat renvoie une liste vide', $empty['results'] === []);
$emptyClient->search('aucun resultat', null);
$check('réponse vide mise en cache', count($emptyHttp->urls) === 1);

$errorHttp = new FakePhotonHttpClient(503, '{}');
$errorClient = $makeClient($errorHttp, 'error');
$httpError = false;
try {
    $errorClient->search('service indisponible', null);
} catch (RuntimeException) {
    $httpError = true;
}
$check('statut 503 levé en RuntimeException', $httpError);

$malformedHttp = new FakePhotonHttpClient(200, 'pas-du-json');
$malformedClient = $makeClient($malformedHttp, 'malformed');
$malformed = false;
try {
    $malformedClient->search('reponse inattendue', null);
} catch (RuntimeException) {
    $malformed = true;
}
$check('réponse malformée levée en RuntimeException', $malformed);

$defaultHttp = new FakePhotonHttpClient();
$defaultClient = new PhotonClient(
    $defaultHttp,
    new FileCache($temporary . DIRECTORY_SEPARATOR . 'cache-default'),
    new GlobalThrottle($temporary . DIRECTORY_SEPARATOR . 'throttle-default'),
    []
);
$defaultClient->search('rue de la paix', null);
$check('configuration absente utilise les valeurs par défaut', str_contains($defaultHttp->urls[0], 'https://photon.komoot.io/api/?'));

$deleteDirectory = static function (string $directory) use (&$deleteDirectory): void {
    if (!is_dir($directory)) {
        return;
    }
    foreach (scandir($directory) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $path = $directory . DIRECTORY_SEPARATOR . $entry;
        is_dir($path) ? $deleteDirectory($path) : unlink($path);
    }
    rmdir($directory);
};
$deleteDirectory($temporary);

printf("\n%d assertions, %d échec(s)\n", $assertions, count($failures));
exit($failures === [] ? 0 : 1);
