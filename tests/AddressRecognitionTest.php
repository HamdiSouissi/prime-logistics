<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\AddressGuard;
use PrimeLogistics\Services\AddressQuerySimplifier;
use PrimeLogistics\Services\ArrondissementNormalizer;
use PrimeLogistics\Services\NominatimClient;
use PrimeLogistics\Services\TextSanitizer;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;

/** Transport factice : aucune requête réseau, trace des paramètres `q` envoyés. */
final class FakeGeocodeHttpClient implements HttpClientInterface
{
    /** @var list<string> */
    public array $queries = [];

    public function __construct(private readonly bool $emptyFirst = true)
    {
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $parameters = [];
        parse_str((string) parse_url($url, PHP_URL_QUERY), $parameters);
        $query = (string) ($parameters['q'] ?? '');
        $this->queries[] = $query;

        if ($this->emptyFirst && count($this->queries) === 1) {
            return ['status' => 200, 'body' => '[]', 'headers' => []];
        }

        $result = [[
            'lat' => 45.764,
            'lon' => 4.835,
            'type' => 'house',
            'place_id' => 123,
            'address' => [
                'house_number' => '12',
                'road' => 'Rue de la République',
                'postcode' => '69002',
                'city' => 'Lyon',
            ],
        ]];

        return ['status' => 200, 'body' => json_encode($result), 'headers' => []];
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel POST inattendu pendant le géocodage.');
    }
}

/** Transport factice pour le géocodage inverse : aucune requête réseau, trace des URL. */
final class FakeReverseHttpClient implements HttpClientInterface
{
    /** @var list<string> */
    public array $urls = [];

    /** @var list<array<string, string>> */
    public array $headers = [];

    public function __construct(private readonly bool $withResult = true)
    {
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->urls[] = $url;
        $this->headers[] = $headers;

        if (!$this->withResult) {
            return ['status' => 200, 'body' => '{}', 'headers' => []];
        }

        $result = [
            'lat' => '45.7640',
            'lon' => '4.8357',
            'type' => 'house',
            'place_id' => 987,
            'address' => [
                'house_number' => '12',
                'road' => 'Rue de la République',
                'postcode' => '69002',
                'city' => 'Lyon',
            ],
        ];

        return ['status' => 200, 'body' => json_encode($result), 'headers' => []];
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel POST inattendu pendant le géocodage inverse.');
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

$normalizer = new ArrondissementNormalizer();
$simplifier = new AddressQuerySimplifier();
$sanitizer = new TextSanitizer();

// 1. Arrondissements : toutes les formes, sans toucher aux codes postaux existants.
$variants = [
    'Lyon 2' => '69002 Lyon',
    'Lyon 2e' => '69002 Lyon',
    'Lyon 2ème' => '69002 Lyon',
    'lyon2' => '69002 Lyon',
    'Paris 1' => '75001 Paris',
    'Paris 20e' => '75020 Paris',
    'Marseille 16ème' => '13016 Marseille',
];
foreach ($variants as $input => $expected) {
    $check('arrondissement ' . $input, $normalizer->normalize($input) === $expected, $normalizer->normalize($input));
}
$check('code postal existant inchangé', $normalizer->normalize('12 rue 69002 Lyon') === '12 rue 69002 Lyon');
$check('arrondissement hors limite inchangé', $normalizer->normalize('Lyon 21') === 'Lyon 21');
$check(
    'codes dérivés utilisables par AddressGuard',
    $normalizer->derivedPostalCodes('lyon 2, paris 4e, marseille 16ème') === ['69002', '75004', '13016']
);

$guard = new AddressGuard($normalizer);
$source = '12 rue de la republique lyon 2';
$check('code dérivé accepté', $guard->isValid('12 rue de la République 69002 Lyon', $source));
$check('code non dérivé refusé', !$guard->isValid('12 rue de la République 69003 Lyon', $source));

// 2. Recherche simplifiée : rue + code postal, sans la ville redondante ni les mots parasites.
$check(
    'requête simplifiée avec code postal',
    $simplifier->simplify($normalizer->normalize('12 rue de la republique lyon 2')) === '12 rue de la republique 69002'
);
$check(
    'requête simplifiée avec ville conservée',
    $simplifier->simplify('14 rue Martin Luther King Lyon') === '14 rue Martin Luther King Lyon'
);
$check(
    'ville dans le nom de rue préservée',
    $simplifier->simplify('12 rue de Paris 75001') === '12 rue de Paris 75001'
);

// 3. Filtre de noms : les noms de voie connus passent intacts ; seules les formes explicites sont retirées.
$streetNames = [
    '12 rue Victor Hugo 69002 Lyon',
    '5 avenue Jean Jaurès 69007 Lyon',
    '30 rue Saint-Martin 75004 Paris',
    '8 place du Maréchal Lyautey 69006 Lyon',
    '14 rue Martin Luther King',
];
$cleanedNames = explode("\n", $sanitizer->clean(implode("\n", $streetNames)));
$check('5 adresses avec noms de voie intactes', $cleanedNames === $streetNames, implode(' | ', $cleanedNames));

$explicit = "Mme Martin 12 rue Victor Hugo 69002 Lyon\nM. Dupont 5 avenue Jean Jaurès 69007 Lyon\n"
    . "Madame Durand 30 rue Saint-Martin 75004 Paris\nMonsieur Petit 8 place Bellecour\n"
    . "chez Laurent 14 rue Martin Luther King";
$cleanedExplicit = $sanitizer->clean($explicit);
$leaked = array_values(array_filter(
    ['Mme Martin', 'M. Dupont', 'Madame Durand', 'Monsieur Petit', 'chez Laurent'],
    static fn (string $form): bool => mb_stripos($cleanedExplicit, $form) !== false
));
$check('noms explicites retirés', $leaked === [], implode(', ', $leaked));
$check(
    'noms de voie conservés malgré le filtre explicite',
    mb_stripos($cleanedExplicit, 'Saint-Martin') !== false
        && mb_stripos($cleanedExplicit, 'Martin Luther King') !== false
);

// 4. Géocodage en deux temps avec transport factice et verrou global réel (aucun appel réseau).
$temporary = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-address-test-' . bin2hex(random_bytes(4));
$http = new FakeGeocodeHttpClient();
$client = new NominatimClient(
    $http,
    new FileCache($temporary . DIRECTORY_SEPARATOR . 'cache'),
    new GlobalThrottle($temporary . DIRECTORY_SEPARATOR . 'throttle'),
    [
        'base_url' => 'https://geocode.test',
        'global_min_interval_s' => 0.02,
        'cache_ttl' => 60,
    ]
);

$started = microtime(true);
$result = $client->search('12 rue de la republique lyon 2', null);
$elapsed = (microtime(true) - $started) * 1000;
$check('deux requêtes exactement', count($http->queries) === 2, (string) count($http->queries));
$check('première requête normalisée', ($http->queries[0] ?? '') === '12 rue de la republique 69002 Lyon', (string) ($http->queries[0] ?? ''));
$check('seconde requête simplifiée', ($http->queries[1] ?? '') === '12 rue de la republique 69002', (string) ($http->queries[1] ?? ''));
$check('résultat trouvé après secours', count($result['results']) === 1 && !$result['cached']);
$check('deux appels espacés par le throttle', $elapsed >= 15, sprintf('%.1f ms', $elapsed));

$client->search('12 rue de la republique lyon 2', null);
$check('résultat du secours mis en cache', count($http->queries) === 2);

$directHttp = new FakeGeocodeHttpClient(false);
$directClient = new NominatimClient(
    $directHttp,
    new FileCache($temporary . DIRECTORY_SEPARATOR . 'cache-direct'),
    new GlobalThrottle($temporary . DIRECTORY_SEPARATOR . 'throttle-direct'),
    [
        'base_url' => 'https://geocode.test',
        'global_min_interval_s' => 0.0,
        'cache_ttl' => 60,
    ]
);
$directClient->search('20 place bellecour', null);
$check('aucun secours inutile quand la rue suffit', count($directHttp->queries) === 1, (string) count($directHttp->queries));

// 5. Géocodage inverse : URL Nominatim, libellé, throttle et cache partagé.
$reverseHttp = new FakeReverseHttpClient();
$reverseClient = new NominatimClient(
    $reverseHttp,
    new FileCache($temporary . DIRECTORY_SEPARATOR . 'cache-reverse'),
    new GlobalThrottle($temporary . DIRECTORY_SEPARATOR . 'throttle-reverse'),
    [
        'base_url' => 'https://geocode.test',
        'user_agent' => 'PrimeLogistics/0.1 (test@example.com)',
        'language' => 'fr',
        'global_min_interval_s' => 0.0,
        'cache_ttl' => 60,
    ]
);
$place = $reverseClient->reverse(45.764, 4.8357);
$parameters = [];
parse_str((string) parse_url($reverseHttp->urls[0] ?? '', PHP_URL_QUERY), $parameters);
$check('URL de géocodage inverse', str_contains((string) ($reverseHttp->urls[0] ?? ''), '/reverse?'));
$check(
    'paramètres imposés par Nominatim',
    ($parameters['lat'] ?? '') === '45.764'
        && ($parameters['lon'] ?? '') === '4.8357'
        && ($parameters['zoom'] ?? '') === '18'
        && ($parameters['format'] ?? '') === 'jsonv2'
        && ($parameters['accept-language'] ?? '') === 'fr'
);
$check(
    'User-Agent transmis au géocodage inverse',
    str_contains(implode(' ', $reverseHttp->headers[0] ?? []), 'PrimeLogistics/0.1 (test@example.com)')
);
$check(
    'libellé et coordonnées du lieu',
    $place === [
        'label' => '12 Rue de la République, 69002 Lyon',
        'lat' => 45.764,
        'lng' => 4.8357,
        'type' => 'house',
        'place_id' => '987',
    ],
    $place['label'] ?? ''
);

$reverseClient->reverse(45.764, 4.8357);
$check('résultat inverse mis en cache', count($reverseHttp->urls) === 1, (string) count($reverseHttp->urls));

$emptyHttp = new FakeReverseHttpClient(false);
$emptyClient = new NominatimClient(
    $emptyHttp,
    new FileCache($temporary . DIRECTORY_SEPARATOR . 'cache-empty'),
    new GlobalThrottle($temporary . DIRECTORY_SEPARATOR . 'throttle-empty'),
    ['base_url' => 'https://geocode.test', 'global_min_interval_s' => 0.0, 'cache_ttl' => 60]
);
$check('position sans adresse renvoie null', $emptyClient->reverse(0.0, 0.0) === null);
$check('réponse négative mise en cache', $emptyClient->reverse(0.0, 0.0) === null && count($emptyHttp->urls) === 1);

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
