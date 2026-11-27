<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\AddressGuard;
use PrimeLogistics\Services\AiProvider;
use PrimeLogistics\Services\AiService;
use PrimeLogistics\Services\LocalAddressSplitter;
use PrimeLogistics\Services\TextSanitizer;

/** Fournisseur déterministe : aucune requête réseau, trace du prompt reçu. */
final class FakeAiProvider implements AiProvider
{
    public int $calls = 0;
    /** @var list<string> */
    public array $prompts = [];

    /** @param list<array<string, mixed>|null> $responses */
    public function __construct(private array $responses)
    {
    }

    public function name(): string
    {
        return 'fake';
    }

    public function complete(string $systemPrompt, string $userPrompt): ?array
    {
        $this->calls++;
        $this->prompts[] = $systemPrompt . "\n" . $userPrompt;
        return array_shift($this->responses);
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

$sample = <<<'TXT'
Livraison Mme Martin 06 12 34 56 78 12 rue de la republique lyon 2 code 4521B / 45 crs lafayette 69006 ; 3 av berthelot lyon7
20 place bellecour - M. Dupont dupont@mail.fr
8 rue paul bert 69003
TXT;

$sanitizer = new TextSanitizer();
$clean = $sanitizer->clean($sample);
$lines = explode("\n", $clean);

$check('5 lignes d’adresse conservées', count($lines) === 5, (string) count($lines));

$forbidden = ['06 12 34 56 78', 'dupont@mail.fr', '4521B', 'Martin', 'Dupont', 'Livraison'];
$leaked = array_values(array_filter($forbidden, static fn (string $word): bool => mb_stripos($clean, $word) !== false));
$check('aucune donnée personnelle dans le texte nettoyé', $leaked === [], implode(', ', $leaked));

$check(
    'lignes sans élément d’adresse écartées',
    mb_stripos($clean, 'M. Dupont') === false && mb_stripos($clean, 'code') === false
);

$makeService = static function (array $providers, bool $enabled) use ($sanitizer): AiService {
    return new AiService(
        $providers,
        $sanitizer,
        new LocalAddressSplitter(),
        new AddressGuard(),
        $enabled
    );
};

// 1. Groq échoue, Gemini répond : la chaîne de secours est utilisée.
$groq = new FakeAiProvider([null]);
$gemini = new FakeAiProvider([
    ['addresses' => [
        '12 rue de la République Lyon 2',
        '45 cours Lafayette 69006',
        '3 avenue Berthelot Lyon 7',
        '20 place Bellecour',
        '8 rue Paul Bert 69003',
    ]],
]);
$result = $makeService([$groq, $gemini], true)->parse($sample);
$check('Groq en échec puis Gemini : source IA', $result['source'] === 'ai' && $result['provider'] === 'fake');
$check('Gemini appelé une fois', $gemini->calls === 1, (string) $gemini->calls);
$check('5 adresses renvoyées', count($result['addresses']) === 5, (string) count($result['addresses']));

// 2. Réponses invalides : JSON cassé simulé par null, champ manquant puis liste vide.
$broken = new FakeAiProvider([null]);
$missing = new FakeAiProvider([['other' => []]]);
$empty = new FakeAiProvider([['addresses' => []]]);
$result = $makeService([$broken, $missing, $empty], true)->parse($sample);
$check('réponses invalides : repli local', $result['source'] === 'local' && count($result['addresses']) === 5);
$check('tous les fournisseurs ont été essayés', $broken->calls + $missing->calls + $empty->calls === 3);

// 3. Invention d’un numéro absent : la ligne locale prend le relais.
$inventor = new FakeAiProvider([['addresses' => ['8 rue Victor Hugo']]]);
$result = $makeService([$inventor], true)->parse('rue Victor Hugo');
$check('numéro inventé refusé', $result['addresses'] === ['rue Victor Hugo'], implode(' | ', $result['addresses']));
$check('invention signalée comme analyse simple', $result['source'] === 'local');

// 4. IA coupée : aucun fournisseur appelé.
$disabledProvider = new FakeAiProvider([['addresses' => ['adresse inventée']]]);
$result = $makeService([$disabledProvider], false)->parse($sample);
$check('ai.enabled = false : aucun appel externe', $disabledProvider->calls === 0);
$check('ai.enabled = false : découpage local', $result['source'] === 'local' && count($result['addresses']) === 5);

// 5. Résumé : seuls les libellés et les totaux sont transmis.
$summaryProvider = new FakeAiProvider([['summary' => 'Tournée courte entre cinq points.']]);
$summary = $makeService([$summaryProvider], true)->summary(
    ['12 rue de la République', 'Mme Martin 06 12 34 56 78', 'dupont@mail.fr'],
    21200,
    2640
);
$prompt = $summaryProvider->prompts[0] ?? '';
$check('résumé renvoyé', $summary['summary'] === 'Tournée courte entre cinq points.');
$check('totaux au format français dans le prompt', str_contains($prompt, '21,2 km') && str_contains($prompt, '44 min'));
$check(
    'données personnelles retirées du prompt de résumé',
    !str_contains($prompt, '06 12 34 56 78') && !str_contains($prompt, 'dupont@mail.fr')
);

// 6. Résumé indisponible : silence, emplacement laissé masqué côté interface.
$offline = new FakeAiProvider([null]);
$check('résumé indisponible renvoie null', $makeService([$offline], true)->summary(['12 rue de la République'], 1, 1) === null);
$check('résumé désactivé renvoie null sans appel', $makeService([$disabledProvider], false)->summary(['12 rue de la République'], 1, 1) === null);

// 7. Mesure du découpage local (aucun appel réseau).
$started = microtime(true);
for ($index = 0; $index < 100; $index++) {
    $makeService([], false)->parse($sample);
}
$elapsed = (microtime(true) - $started) * 1000 / 100;
$check('découpage local < 10 ms', $elapsed < 10, sprintf('%.2f ms par analyse', $elapsed));

printf("\n%d assertions, %d échec(s)\n", $assertions, count($failures));
exit($failures === [] ? 0 : 1);
