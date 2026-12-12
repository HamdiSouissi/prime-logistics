<?php
declare(strict_types=1);

// V1.3.3 — Tests du service météo (OpenWeatherMap simulé, cache FileCache).
// Exécution : php tests/MeteoTest.php

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\MeteoService;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\HttpClientInterface;

$checks = 0;
$failures = 0;
function check(string $label, bool $ok, string $detail = ''): void
{
    global $checks, $failures;
    $checks++;
    if (!$ok) {
        $failures++;
        echo "ÉCHEC {$label}" . ($detail !== '' ? " — {$detail}" : '') . "\n";
        return;
    }
    echo "OK {$label}\n";
}

final class FauxHttpMeteo implements HttpClientInterface
{
    public int $appels = 0;
    /** @var callable */
    private $handler;

    public function __construct(callable $handler)
    {
        $this->handler = $handler;
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->appels++;
        return ($this->handler)($url);
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        return ['status' => 405, 'body' => '', 'headers' => []];
    }
}

$cacheDir = sys_get_temp_dir() . '/pl_meteo_test_' . bin2hex(random_bytes(4));
$viderCache = static function () use ($cacheDir): void {
    if (!is_dir($cacheDir)) {
        return;
    }
    foreach (glob($cacheDir . '/*') ?: [] as $f) {
        @unlink($f);
    }
};

try {
    // 1. Sans clé → disponible: false, aucun appel HTTP.
    $httpSansCle = new FauxHttpMeteo(static fn (): array => ['status' => 200, 'body' => '{}', 'headers' => []]);
    $srvSansCle = new MeteoService($httpSansCle, new FileCache($cacheDir), '', 1800);
    $resSansCle = $srvSansCle->pourDepot(45.73, 4.83);
    check('sans clé → disponible false', ($resSansCle['disponible'] ?? true) === false);
    check('sans clé → 0 appel HTTP', $httpSansCle->appels === 0);

    // 2. Sans dépôt → disponible: false.
    $srvSansDepot = new MeteoService($httpSansCle, new FileCache($cacheDir), 'cle-test', 1800);
    check('sans dépôt → disponible false', ($srvSansDepot->pourDepot(null, 4.83)['disponible'] ?? true) === false);

    // 3. Réponse simulée pluie → icone: pluie, prevision: pluie en cours.
    $viderCache();
    $httpPluie = new FauxHttpMeteo(static function (string $url): array {
        return [
            'status' => 200,
            'body' => json_encode([
                'main' => ['temp' => 7.4],
                'weather' => [['id' => 500, 'description' => 'pluie légère']],
            ]),
            'headers' => [],
        ];
    });
    $srvPluie = new MeteoService($httpPluie, new FileCache($cacheDir), 'cle-test', 1800);
    $resPluie = $srvPluie->pourDepot(45.73, 4.83);
    check('pluie simulée → disponible true', ($resPluie['disponible'] ?? false) === true);
    check('pluie simulée → température arrondie (7)', ($resPluie['temperature'] ?? null) === 7);
    check('pluie simulée → icône pluie', ($resPluie['icone'] ?? '') === 'pluie');
    check('pluie simulée → description conservée', ($resPluie['description'] ?? '') === 'pluie légère');
    check('pluie simulée → prevision « pluie en cours »', ($resPluie['prevision'] ?? '') === 'pluie en cours');

    // 4. Deux appels → cache utilisé (aucun nouvel appel HTTP).
    $appelsAvant = $httpPluie->appels;
    $resCache = $srvPluie->pourDepot(45.731, 4.832); // même arrondi 45.73 / 4.83
    check('deuxième appel → servi depuis le cache', $httpPluie->appels === $appelsAvant && ($resCache['temperature'] ?? null) === 7);

    // 5. Ciel dégagé + pluie annoncée dans forecast → « pluie vers 14 h » (Europe/Paris).
    $viderCache();
    $ts14h = (new DateTimeImmutable('2026-12-12 14:00:00', new DateTimeZone('Europe/Paris')))->getTimestamp();
    $httpPrev = new FauxHttpMeteo(static function (string $url) use ($ts14h): array {
        if (str_contains($url, '/weather')) {
            return [
                'status' => 200,
                'body' => json_encode([
                    'main' => ['temp' => 11.6],
                    'weather' => [['id' => 800, 'description' => 'ciel dégagé']],
                ]),
                'headers' => [],
            ];
        }
        return [
            'status' => 200,
            'body' => json_encode([
                'list' => [
                    ['dt' => $ts14h - 3600, 'weather' => [['id' => 802]]],
                    ['dt' => $ts14h, 'weather' => [['id' => 501]]],
                ],
            ]),
            'headers' => [],
        ];
    });
    $srvPrev = new MeteoService($httpPrev, new FileCache($cacheDir), 'cle-test', 1800);
    $resPrev = $srvPrev->pourDepot(45.75, 4.85);
    check('soleil + prévision pluie → icône soleil', ($resPrev['icone'] ?? '') === 'soleil');
    check('soleil + prévision pluie → « pluie vers 14 h »', ($resPrev['prevision'] ?? '') === 'pluie vers 14 h', (string) ($resPrev['prevision'] ?? ''));

    // 6. Erreur HTTP → disponible: false (sans exception) et mise en cache de l'échec.
    $viderCache();
    $httpErr = new FauxHttpMeteo(static fn (): array => ['status' => 503, 'body' => 'Service Unavailable', 'headers' => []]);
    $srvErr = new MeteoService($httpErr, new FileCache($cacheDir), 'cle-test', 1800);
    $resErr1 = $srvErr->pourDepot(45.76, 4.86);
    $resErr2 = $srvErr->pourDepot(45.76, 4.86);
    check('erreur HTTP → disponible false', ($resErr1['disponible'] ?? true) === false);
    check('erreur HTTP → mise en cache 5 min (1 seul appel)', $httpErr->appels === 1 && ($resErr2['disponible'] ?? true) === false);
} finally {
    $viderCache();
    @rmdir($cacheDir);
}

echo "\n{$checks} contrôles, {$failures} échec(s)\n";
exit($failures > 0 ? 1 : 0);
