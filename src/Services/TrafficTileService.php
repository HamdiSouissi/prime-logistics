<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use DateTimeZone;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\HttpClientInterface;
use RuntimeException;
use Throwable;

/**
 * Proxy serveur pour les tuiles raster TomTom Traffic Flow (style relative0).
 * Cache disque 60 s, compteur journalier hors cache et plafond configurable.
 */
final class TrafficTileService
{
    public const MIN_ZOOM = 10;
    public const MAX_ZOOM = 18;
    public const DEFAULT_DAILY_LIMIT = 6000;
    public const DEFAULT_CACHE_TTL_S = 60;
    public const DEFAULT_TIMEOUT_S = 4;

    private const BASE_URL = 'https://api.tomtom.com/traffic/map/4/tile/flow/relative0';

    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly FileCache $cache,
        private readonly string $quotaDirectory,
        private readonly string $apiKey,
        private readonly int $dailyLimit = self::DEFAULT_DAILY_LIMIT,
        private readonly string $timezone = 'Europe/Paris',
        private readonly int $cacheTtlS = self::DEFAULT_CACHE_TTL_S,
        private readonly int $timeoutS = self::DEFAULT_TIMEOUT_S,
    ) {
    }

    /**
     * Valide les coordonnées (z dans [10..18], x et y dans [0..2^z - 1]).
     *
     * @return array{z: int, x: int, y: int}|null
     */
    public static function validerCoords(mixed $z, mixed $x, mixed $y): ?array
    {
        $zi = self::entierPositif($z);
        $xi = self::entierPositif($x);
        $yi = self::entierPositif($y);
        if ($zi === null || $xi === null || $yi === null) {
            return null;
        }
        if ($zi < self::MIN_ZOOM || $zi > self::MAX_ZOOM) {
            return null;
        }
        $max = (1 << $zi) - 1;
        if ($xi > $max || $yi > $max) {
            return null;
        }

        return ['z' => $zi, 'x' => $xi, 'y' => $yi];
    }

    /** Retourne les octets PNG de la tuile, ou null si indisponible / plafond / sans clé. */
    public function obtenirTuile(int $z, int $x, int $y): ?string
    {
        if (self::validerCoords($z, $x, $y) === null) {
            return null;
        }
        $cle = trim($this->apiKey);
        if ($cle === '') {
            return null;
        }

        $cacheKey = sprintf('flow-relative0-%d-%d-%d', $z, $x, $y);
        $enCache = $this->cache->get($cacheKey);
        if (is_array($enCache) && is_string($enCache['b64'] ?? null)) {
            $png = base64_decode($enCache['b64'], true);
            if ($png !== false && $png !== '') {
                return $png;
            }
        }

        if (!$this->reserverAppelJournalier()) {
            return null;
        }

        $url = sprintf(
            '%s/%d/%d/%d.png?tileSize=256&key=%s',
            self::BASE_URL,
            $z,
            $x,
            $y,
            rawurlencode($cle)
        );
        try {
            $reponse = $this->http->get($url, ['Accept: image/png'], $this->timeoutS);
        } catch (Throwable) {
            return null;
        }

        $status = (int) ($reponse['status'] ?? 0);
        $corps = (string) ($reponse['body'] ?? '');
        if ($status !== 200 || $corps === '') {
            return null;
        }

        $this->cache->set($cacheKey, ['b64' => base64_encode($corps)], max(1, $this->cacheTtlS));

        return $corps;
    }

    /** Nombre de requêtes TomTom comptées aujourd'hui (hors cache). */
    public function utiliseesAujourdhui(): int
    {
        $handle = $this->ouvrirCompteur();
        try {
            flock($handle, LOCK_SH);

            return (int) ($this->lireCompteur($handle)['used'] ?? 0);
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    private function reserverAppelJournalier(): bool
    {
        if ($this->dailyLimit <= 0) {
            return false;
        }
        $handle = $this->ouvrirCompteur();
        try {
            flock($handle, LOCK_EX);
            $etat = $this->lireCompteur($handle);
            if ($etat['used'] >= $this->dailyLimit) {
                return false;
            }
            $etat['used']++;
            rewind($handle);
            ftruncate($handle, 0);
            fwrite($handle, (string) json_encode($etat, JSON_THROW_ON_ERROR));
            fflush($handle);

            return true;
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    /** @return array{date: string, used: int} */
    private function lireCompteur($handle): array
    {
        $raw = stream_get_contents($handle);
        $jour = $this->dateCourante();
        if ($raw === false || $raw === '') {
            return ['date' => $jour, 'used' => 0];
        }
        $etat = json_decode($raw, true);
        if (!is_array($etat) || ($etat['date'] ?? null) !== $jour) {
            return ['date' => $jour, 'used' => 0];
        }

        return ['date' => $jour, 'used' => max(0, (int) ($etat['used'] ?? 0))];
    }

    /** @return resource */
    private function ouvrirCompteur()
    {
        if (!is_dir($this->quotaDirectory)
            && !mkdir($this->quotaDirectory, 0775, true)
            && !is_dir($this->quotaDirectory)
        ) {
            throw new RuntimeException('Impossible de créer le compteur des tuiles trafic.');
        }
        $fichier = $this->quotaDirectory . DIRECTORY_SEPARATOR . 'tiles-' . $this->dateCourante() . '.json';
        $handle = fopen($fichier, 'c+');
        if ($handle === false) {
            throw new RuntimeException('Compteur des tuiles trafic indisponible.');
        }

        return $handle;
    }

    private function dateCourante(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone($this->timezone)))->format('Y-m-d');
    }

    private static function entierPositif(mixed $valeur): ?int
    {
        if (is_int($valeur)) {
            return $valeur >= 0 ? $valeur : null;
        }
        if (is_string($valeur) && preg_match('/^\d{1,10}$/', $valeur) === 1) {
            return (int) $valeur;
        }

        return null;
    }
}
