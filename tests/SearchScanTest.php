<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\AddressScanService;
use PrimeLogistics\Services\AddressSearchService;
use PrimeLogistics\Services\ExplicitAddressResolver;
use PrimeLogistics\Services\GeminiClient;
use PrimeLogistics\Services\TextSanitizer;
use PrimeLogistics\Support\Abbreviations;
use PrimeLogistics\Support\AiRequestJournal;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use PrimeLogistics\Support\HttpMultiClientInterface;

/** Transport parallèle factice : aucune requête réseau. */
final class FakeSearchTransport implements HttpMultiClientInterface
{
    /** @var list<array<string, array{url: string, headers: list<string>, timeout: int}>> */
    public array $batches = [];

    /** @param array<string, array{status:int, body:string}>|callable $responses */
    public function __construct(private readonly mixed $responses)
    {
    }

    public function getMany(array $requests): array
    {
        $this->batches[] = $requests;
        if (is_callable($this->responses)) {
            $responses = [];
            foreach ($requests as $key => $request) {
                parse_str((string) parse_url($request['url'], PHP_URL_QUERY), $parameters);
                $responses[$key] = ($this->responses)($key, (string) ($parameters['q'] ?? ''));
            }

            return $responses;
        }

        return $this->responses;
    }
}

/** Transport HTTP simple factice : enregistre les URL et les en-têtes des appels explicites. */
final class FakeExplicitTransport implements HttpClientInterface
{
    /** @var list<array{url: string, headers: list<string>, timeout: int}> */
    public array $calls = [];

    /** @param array<string, array{status:int, body:string}> $responses */
    public function __construct(private readonly array $responses)
    {
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->calls[] = ['url' => $url, 'headers' => $headers, 'timeout' => $timeout];
        $key = str_contains($url, '/api/') ? 'photon' : 'nominatim';

        return $this->responses[$key] ?? ['status' => 503, 'body' => '', 'headers' => []];
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel POST inattendu pendant la résolution d’adresse.');
    }
}

/** Transport IA factice : renvoie un texte JSON Gemini configurable. */
final class FakeVisionTransport implements HttpClientInterface
{
    public int $calls = 0;

    public function __construct(private readonly string $json)
    {
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel GET inattendu pendant le scan.');
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        $this->calls++;
        $payload = json_decode($body, true);
        if (!isset($payload['contents'][0]['parts'][0]['inline_data']['data'])) {
            throw new RuntimeException('Image absente de la requête vision.');
        }

        return [
            'status' => 200,
            'body' => json_encode([
                'candidates' => [[
                    'content' => ['parts' => [['text' => $this->json]]],
                ]],
            ]),
            'headers' => [],
        ];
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
    $failures[] = $name;
    printf("ÉCHEC %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
};

$temporary = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-search-' . bin2hex(random_bytes(4));
$config = [
    'ign' => ['base_url' => 'https://ign.test/geocodage/search', 'index' => 'address,poi', 'api_key' => ''],
    'photon' => ['base_url' => 'https://photon.test'],
    'nominatim' => [
        'base_url' => 'https://nominatim.test',
        'user_agent' => 'PrimeLogisticsTest/1.0',
        'countrycodes' => 'it',
        'language' => 'fr',
    ],
    'search' => ['user_agent' => 'PrimeLogisticsTest/1.0', 'limit' => 5, 'global_min_interval_s' => 0.0],
];

$fixtures = json_decode((string) file_get_contents(__DIR__ . '/fixtures/search-responses.json'), true, 512, JSON_THROW_ON_ERROR);
$fixtureKey = static function (string $query) use ($fixtures): string {
    $aliases = [
        'orly 3' => 'orly terminal 3',
        'aeroport paris charles de gaulle terminal 1' => 'cdg terminal 1',
        'aeroport paris charles de gaulle' => 'cdg',
        'aeroport paris charles de gaulle terminal 2e' => 'cdg t2e',
        '12 via garibaldi parme' => '12 via garibaldi parma',
        'rue de la republique' => 'rue de la republique lyon',
    ];
    $normalized = Abbreviations::normalize($query);
    $key = $aliases[$normalized] ?? $normalized;
    if (isset($fixtures[$key])) {
        return $key;
    }
    foreach (array_keys($fixtures) as $name) {
        if (Abbreviations::normalize($name) === $normalized) {
            return $name;
        }
    }

    return '';
};
$responder = static function (string $provider, string $query) use ($fixtures, $fixtureKey): array {
    $key = $fixtureKey($query);

    if ($key === '') {
        return ['status' => 503, 'body' => ''];
    }
    $fixture = $fixtures[$key][$provider];
    $fixture['body'] = json_encode($fixture['body'], JSON_THROW_ON_ERROR);

    return $fixture;
};

$paris = ['lat' => 48.8566, 'lng' => 2.3522];
$transport = new FakeSearchTransport($responder);
$service = new AddressSearchService(
    $transport,
    new FileCache($temporary . '/cache'),
    new GlobalThrottle($temporary . '/throttle'),
    $config
);

$cases = [
    ['orly terminal 3', 'Orly 3', 'landmark', 'Orly', 1],
    ['orly t3', 'Orly 3', 'landmark', 'Orly', 1],
    ['cdg terminal 1', 'Terminal 1', 'landmark', 'Charles de Gaulle', 3],
    ['CDG', 'Aéroport Paris-Charles de Gaulle', 'landmark', 'Roissy', 1],
    ['cdg t2e', 'Terminal 2E', 'landmark', 'Le Mesnil-Amelot', 3],
    ['12 via garibaldi parma', 'Via Giuseppe Garibaldi', 'photon', 'Parme', 1],
    ['12 rue de la Paix Paris', '12 Rue de la Paix 75002 Paris', 'ign', '75002 Paris', 1],
];
foreach ($cases as [$query, $label, $source, $secondary, $maxPosition]) {
    $data = $service->search($query, $paris);
    $position = null;
    foreach ($data['results'] as $index => $row) {
        if ($row['label'] === $label && str_contains((string) $row['secondary'], $secondary)) {
            $position = $index + 1;
            break;
        }
    }
    $check(
        sprintf('« %s » → %s', $query, $label),
        $position !== null && $position <= $maxPosition && $data['results'][$position - 1]['source'] === $source,
        sprintf('position %s', $position ?? 'aucune')
    );
}

$check('deux variantes envoyées par lot', count($transport->batches) >= 2 && count($transport->batches[0]) === 2);
$firstUrls = array_merge(
    array_column($transport->batches[0], 'url'),
    array_column($transport->batches[1], 'url')
);
$check('requête d’origine et requête développée', str_contains($firstUrls[0] ?? '', 'q=orly+terminal+3') && str_contains($firstUrls[2] ?? '', 'q=orly+3'));

$lyon = ['lat' => 45.764, 'lng' => 4.835];
$lyonService = new AddressSearchService(
    new FakeSearchTransport($responder),
    new FileCache($temporary . '/cache-lyon'),
    new GlobalThrottle($temporary . '/throttle'),
    $config
);
$lyonData = $lyonService->search('rue de la république', $lyon);
$first = $lyonData['results'][0] ?? [];
$check('dépôt Lyon : résultat lyonnais en tête', str_contains((string) ($first['secondary'] ?? ''), 'Lyon'), (string) ($first['label'] ?? ''));

$second = $service->search('12 rue de la Paix Paris', $paris);
$check('cache servi sans second appel', $second['cached'] === true);

$otherZone = $service->search('12 rue de la Paix Paris', $lyon);
$check('zone différente invalide le cache', $otherZone['cached'] === false);

$fallbackBody = json_encode(['features' => [[
    'type' => 'Feature',
    'geometry' => ['coordinates' => [10.329, 44.807]],
    'properties' => ['name' => 'Parme', 'city' => 'Parme', 'postcode' => '43121', 'type' => 'street'],
]]]);
$fallback = new AddressSearchService(
    new FakeSearchTransport([
        'ign' => ['status' => 503, 'body' => ''],
        'photon' => ['status' => 200, 'body' => $fallbackBody],
    ]),
    new FileCache($temporary . '/cache2'),
    new GlobalThrottle($temporary . '/throttle'),
    $config
);
$onlyPhoton = $fallback->search('parme', null);
$check('repli Photon si IGN indisponible', count($onlyPhoton['results']) === 1 && $onlyPhoton['results'][0]['source'] === 'photon');

$bothTransport = new FakeSearchTransport([
    'ign' => ['status' => 503, 'body' => ''],
    'photon' => ['status' => 503, 'body' => ''],
]);
$bothDown = new AddressSearchService(
    $bothTransport,
    new FileCache($temporary . '/cache3'),
    new GlobalThrottle($temporary . '/throttle'),
    $config
);
$thrown = false;
try {
    $bothDown->search('parme', null);
} catch (RuntimeException) {
    $thrown = true;
}
$check('erreur propre si les deux services échouent', $thrown);
$nomInSearch = false;
foreach ($bothTransport->batches as $batch) {
    foreach (array_keys($batch) as $provider) {
        $nomInSearch = $nomInSearch || $provider === 'nominatim';
    }
}
$check('aucun Nominatim pendant la frappe', !$nomInSearch);
$check('URL Photon couchée sur /api', str_contains(
    AddressSearchService::photonUrl('parme', null, 5, $config),
    'https://photon.test/api/?'
));

$explicitBody = json_encode(['features' => [[
    'type' => 'Feature',
    'geometry' => ['coordinates' => [10.3295, 44.8077]],
    'properties' => ['name' => 'Via Giuseppe Garibaldi', 'city' => 'Parma', 'street' => 'Via Giuseppe Garibaldi', 'type' => 'street'],
]]], JSON_THROW_ON_ERROR);
$explicitTransport = new FakeExplicitTransport([
    'photon' => ['status' => 200, 'body' => $explicitBody],
    'nominatim' => ['status' => 503, 'body' => ''],
]);
$explicit = new ExplicitAddressResolver(
    $explicitTransport,
    new FileCache($temporary . '/cache-explicit'),
    new GlobalThrottle($temporary . '/throttle-explicit'),
    $config
);
$resolved = $explicit->resolve('12 via garibaldi parma', $paris);
$check('validation explicite : Photon suffit sans Nominatim', $resolved['source'] === 'photon' && count($explicitTransport->calls) === 1);
$check('bbox Parma ajoutée à Photon', str_contains($explicitTransport->calls[0]['url'], 'bbox='));

$nomRows = [[
    'name' => 'Via Giuseppe Garibaldi',
    'display_name' => '12, Via Giuseppe Garibaldi, Parma Centro, Parma, Emilia-Romagna, 43121, Italia',
    'lat' => '44.8077437',
    'lon' => '10.3295341',
    'type' => 'residential',
]];
$fallbackTransport = new FakeExplicitTransport([
    'photon' => ['status' => 503, 'body' => ''],
    'nominatim' => ['status' => 200, 'body' => json_encode($nomRows, JSON_THROW_ON_ERROR)],
]);
$fallbackResolver = new ExplicitAddressResolver(
    $fallbackTransport,
    new FileCache($temporary . '/cache-explicit-fallback'),
    new GlobalThrottle($temporary . '/throttle-explicit'),
    $config
);
$fallbackResult = $fallbackResolver->resolve('12 via garibaldi parma', $paris);
$nomFirst = $fallbackResult['results'][0] ?? [];
$check(
    'Nominatim uniquement après échec Photon',
    $fallbackResult['source'] === 'nominatim'
        && str_contains((string) ($nomFirst['secondary'] ?? ''), 'Parma')
        && count($fallbackTransport->calls) === 2,
    (string) ($nomFirst['label'] ?? '')
);
$nomCall = $fallbackTransport->calls[1] ?? [];
$check('User-Agent Nominatim identifié', in_array('User-Agent: PrimeLogisticsTest/1.0', $nomCall['headers'] ?? [], true));
$cachedFallback = $fallbackResolver->resolve('12 via garibaldi parma', $paris);
$check('cache de la résolution explicite', $cachedFallback['cached'] === true && count($fallbackTransport->calls) === 2);

$check('abréviations développées sans accents', Abbreviations::expand('CDG T1') === 'aeroport paris charles de gaulle terminal 1');
$check('abréviation Orly terminal', Abbreviations::expand('orly t3') === 'orly 3');
$check('mots dans n’importe quel ordre', Abbreviations::words('terminal 3 orly') === ['terminal', '3', 'orly']);
$check('distance de déduplication', AddressSearchService::distanceMeters(48.867, 2.340, 48.868, 2.341) < 150.0);

$png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', true);
if (!is_string($png)) {
    throw new RuntimeException('Image de test invalide.');
}
$check('type MIME réel détecté', AddressScanService::detectMime($png) === 'image/png');
$check('image trop lourde refusée', AddressScanService::detectMime(str_repeat('x', AddressScanService::MAX_IMAGE_BYTES + 1)) === null);

$ocr = json_encode([
    'found' => true,
    'rawText' => 'Mme Dupont 06 12 34 56 78 — 12 rue de la Paiz 75002 Paris',
    'address' => 'Appeler Jean 12 Rue de la Paix 75002 Paris',
    'corrected' => true,
    'confidence' => 0.86,
    'alternatives' => ['12 Rue de la Paix, Paris'],
]);
if (!is_string($ocr)) {
    throw new RuntimeException('JSON de test invalide.');
}
$visionTransport = new FakeVisionTransport($ocr);
$vision = new GeminiClient(
    $visionTransport,
    new AiRequestJournal($temporary . '/logs', false),
    ['api_key' => 'test-key', 'model' => 'gemini-test'],
    15
);
$scan = (new AddressScanService($vision, new TextSanitizer()))->scan($png, 'image/png');

$check('appel vision effectué une fois', $visionTransport->calls === 1);
$check('adresse du destinataire renvoyée', ($scan['address'] ?? '') === '12 Rue de la Paix 75002 Paris');
$check('aucun nom ni téléphone dans la réponse', !preg_match('/Dupont|Jean|06 12 34 56 78/', json_encode($scan) ?: ''));
$check('confidence conservée', ($scan['confidence'] ?? 0) === 0.86);
$check('alternative conservée', count($scan['alternatives'] ?? []) === 1);

$unreadable = new FakeVisionTransport(json_encode(['found' => false, 'reason' => 'unreadable']));
$scanUnreadable = (new AddressScanService(
    new GeminiClient($unreadable, new AiRequestJournal($temporary . '/logs', false), ['api_key' => 'test-key'], 15),
    new TextSanitizer()
))->scan($png, 'image/png');
$check('photo floue signalée sans erreur', ($scanUnreadable['found'] ?? true) === false && $scanUnreadable['reason'] === 'unreadable');

$noKey = new GeminiClient(
    new FakeVisionTransport($ocr),
    new AiRequestJournal($temporary . '/logs', false),
    ['api_key' => '', 'model' => 'gemini-test'],
    15
);
$check('clé absente : aucune requête externe', (new AddressScanService($noKey, new TextSanitizer()))->scan($png, 'image/png')['reason'] === 'unavailable');

printf("\n%d assertions, %d échec(s)\n", $assertions, count($failures));
exit(count($failures) === 0 ? 0 : 1);
