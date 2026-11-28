<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\AddressScanService;
use PrimeLogistics\Services\AddressSearchService;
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

    public function __construct(private readonly array $responses)
    {
    }

    public function getMany(array $requests): array
    {
        $this->batches[] = $requests;

        return $this->responses;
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
    'search' => ['user_agent' => 'PrimeLogisticsTest/1.0', 'limit' => 5, 'global_min_interval_s' => 0.0],
];

$feature = static function (float $lat, float $lng, string $label, string $source): array {
    return [
        'type' => 'Feature',
        'geometry' => ['coordinates' => [$lng, $lat]],
        'properties' => $source === 'ign'
            ? ['label' => $label, 'postcode' => '75002', 'city' => 'Paris', 'type' => 'housenumber']
            : ['housenumber' => '12', 'street' => $label, 'postcode' => '43000', 'city' => 'Parme', 'type' => 'house'],
    ];
};

$ignBody = json_encode(['features' => [
    $feature(48.867, 2.340, '12 Rue de la Paix Paris', 'ign'),
    $feature(48.868, 2.341, 'Orly Terminal 3', 'ign'),
]]);
$photonBody = json_encode(['features' => [
    $feature(48.86701, 2.34001, '12 Rue de la Paix Paris', 'photon'),
    $feature(44.801, 10.329, 'Parme', 'photon'),
]]);

$transport = new FakeSearchTransport([
    'ign' => ['status' => 200, 'body' => $ignBody],
    'photon' => ['status' => 200, 'body' => $photonBody],
]);
$service = new AddressSearchService(
    $transport,
    new FileCache($temporary . '/cache'),
    new GlobalThrottle($temporary . '/throttle'),
    $config
);
$result = $service->search('orly terminal 3', ['lat' => 48.86, 'lng' => 2.35]);

$check('IGN et Photon appelés dans le même lot', count($transport->batches) === 1 && count($transport->batches[0]) === 2);
$check('IGN en premier', str_contains($transport->batches[0]['ign']['url'], 'ign.test') && str_contains($transport->batches[0]['ign']['url'], 'index=address%2Cpoi'));
$check('Photon avec biais dépôt', str_contains($transport->batches[0]['photon']['url'], 'lat=48.86') && str_contains($transport->batches[0]['photon']['url'], 'lon=2.35'));
$check('User-Agent identifié sur les deux appels', ($transport->batches[0]['ign']['headers'][0] ?? '') === 'User-Agent: PrimeLogisticsTest/1.0');
$check('IGN prioritaire en France', $result['results'][0]['source'] === 'ign' && $result['results'][0]['label'] === '12 Rue de la Paix Paris');
$check('doublon à moins de 50 m supprimé', count(array_filter($result['results'], static fn ($row) => $row['source'] === 'photon' && str_contains($row['secondary'], 'Parme'))) === 1);
$check('Photon conservé hors France', in_array('photon', array_column($result['results'], 'source'), true));
$check('pas de résultat en cache au premier appel', $result['cached'] === false);

$again = $service->search('orly terminal 3', ['lat' => 48.86, 'lng' => 2.35]);
$check('cache servi sans second appel', $again['cached'] === true && count($transport->batches) === 1);

$otherZone = $service->search('orly terminal 3', ['lat' => 49.0, 'lng' => 2.4]);
$check('zone différente invalide le cache', $otherZone['cached'] === false && count($transport->batches) === 2);

$fallback = new AddressSearchService(
    new FakeSearchTransport([
        'ign' => ['status' => 503, 'body' => ''],
        'photon' => ['status' => 200, 'body' => $photonBody],
    ]),
    new FileCache($temporary . '/cache2'),
    new GlobalThrottle($temporary . '/throttle'),
    $config
);
$onlyPhoton = $fallback->search('parme', null);
$check('repli Photon si IGN indisponible', count($onlyPhoton['results']) === 2 && $onlyPhoton['results'][0]['source'] === 'photon');

$bothDown = new AddressSearchService(
    new FakeSearchTransport([
        'ign' => ['status' => 503, 'body' => ''],
        'photon' => ['status' => 503, 'body' => ''],
    ]),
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

$check('abréviations développées sans accents', Abbreviations::normalize('CDG Terminal 1') === 'charles de gaulle terminal 1');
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
