<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use DateTimeZone;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\HttpClientInterface;
use PrimeLogistics\Support\Logger;
use Throwable;

/** Météo du dépôt via OpenWeatherMap (offre gratuite), avec cache partagé. */
final class MeteoService
{
    private const URL_ACTUELLE = 'https://api.openweathermap.org/data/2.5/weather';
    private const URL_PREVISION = 'https://api.openweathermap.org/data/2.5/forecast';
    private const TIMEOUT_S = 4;
    private const TTL_ECHEC_S = 300;
    private const CATEGORIES_ALERTE = ['pluie', 'neige', 'orage'];

    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly FileCache $cache,
        private readonly string $apiKey,
        private readonly int $cacheTtlS = 1800,
        private readonly ?Logger $logger = null,
    ) {
    }

    /** Retourne la météo du dépôt (ou ['disponible' => false, 'raison' => ...] sans jamais lever d'erreur 500). */
    public function pourDepot(?float $lat, ?float $lng): array
    {
        $cle = trim($this->apiKey);
        if ($cle === '') {
            return ['disponible' => false, 'raison' => 'sans_cle'];
        }
        if ($lat === null || $lng === null || !is_finite($lat) || !is_finite($lng)) {
            return ['disponible' => false, 'raison' => 'sans_depot'];
        }

        $cacheKey = 'meteo:' . number_format(round($lat, 2), 2, '.', '') . ':' . number_format(round($lng, 2), 2, '.', '');
        $enCache = $this->cache->get($cacheKey);
        if (is_array($enCache) && array_key_exists('disponible', $enCache)) {
            return $enCache;
        }

        $resultat = $this->interrogerFournisseur($cle, $lat, $lng);
        $ttl = ($resultat['disponible'] ?? false) === true ? max(60, $this->cacheTtlS) : self::TTL_ECHEC_S;
        $this->cache->set($cacheKey, $resultat, $ttl);
        return $resultat;
    }

    /** Convertit un statut HTTP OpenWeatherMap en raison normalisée. */
    public static function raisonDepuisStatut(int $statut): string
    {
        return match ($statut) {
            401 => 'cle_refusee',
            429 => 'quota',
            default => 'http_' . $statut,
        };
    }

    /** Retire l'identifiant d'API (`appid=...`) d'un message d'erreur réseau. */
    public static function nettoyerMessage(string $message): string
    {
        $nettoye = preg_replace('/appid=.*$/is', '', $message);

        return trim($nettoye ?? $message);
    }

    public static function iconeDepuisCode(int $code): string
    {
        if ($code >= 200 && $code < 300) {
            return 'orage';
        }
        if (($code >= 300 && $code < 400) || ($code >= 500 && $code < 600)) {
            return 'pluie';
        }
        if ($code >= 600 && $code < 700) {
            return 'neige';
        }
        if ($code >= 700 && $code < 800) {
            return 'brouillard';
        }
        if ($code === 800) {
            return 'soleil';
        }
        if ($code === 801 || $code === 802) {
            return 'eclaircies';
        }
        return 'nuages';
    }

    private function interrogerFournisseur(string $cle, float $lat, float $lng): array
    {
        $query = http_build_query([
            'lat' => $lat,
            'lon' => $lng,
            'units' => 'metric',
            'lang' => 'fr',
            'appid' => $cle,
        ]);

        try {
            $repActuelle = $this->http->get(self::URL_ACTUELLE . '?' . $query, [], self::TIMEOUT_S);
        } catch (Throwable $erreur) {
            return $this->echec('reseau', 0, self::nettoyerMessage($erreur->getMessage()));
        }
        $statut = (int) ($repActuelle['status'] ?? 0);
        if ($statut !== 200) {
            return $this->echec(self::raisonDepuisStatut($statut), $statut);
        }
        $actuelle = json_decode((string) ($repActuelle['body'] ?? ''), true);
        if (!is_array($actuelle) || !isset($actuelle['main']['temp']) || !is_numeric($actuelle['main']['temp'])) {
            return $this->echec('reponse_invalide', $statut);
        }

        $weather = $actuelle['weather'][0] ?? null;
        if (!is_array($weather) || !isset($weather['id']) || !is_numeric($weather['id'])) {
            return $this->echec('reponse_invalide', $statut);
        }

        $temperature = (int) round((float) $actuelle['main']['temp']);
        $icone = self::iconeDepuisCode((int) $weather['id']);
        $description = trim((string) ($weather['description'] ?? ''));

        $prevision = null;
        if (in_array($icone, self::CATEGORIES_ALERTE, true)) {
            $prevision = $icone . ' en cours';
        } else {
            $prevision = $this->calculerPrevision($query);
        }

        return [
            'disponible' => true,
            'temperature' => $temperature,
            'icone' => $icone,
            'description' => $description,
            'prevision' => $prevision,
        ];
    }

    private function calculerPrevision(string $query): ?string
    {
        try {
            $rep = $this->http->get(self::URL_PREVISION . '?' . $query, [], self::TIMEOUT_S);
        } catch (Throwable) {
            return null;
        }
        if (($rep['status'] ?? 0) !== 200) {
            return null;
        }
        $data = json_decode((string) ($rep['body'] ?? ''), true);
        $creneaux = is_array($data['list'] ?? null) ? array_slice($data['list'], 0, 4) : [];
        $paris = new DateTimeZone('Europe/Paris');

        foreach ($creneaux as $creneau) {
            if (!is_array($creneau)) {
                continue;
            }
            $code = $creneau['weather'][0]['id'] ?? null;
            if (!is_numeric($code)) {
                continue;
            }
            $categorie = self::iconeDepuisCode((int) $code);
            if (!in_array($categorie, self::CATEGORIES_ALERTE, true)) {
                continue;
            }
            $dt = $creneau['dt'] ?? null;
            if (!is_numeric($dt)) {
                continue;
            }
            $heure = (new DateTimeImmutable('@' . (int) $dt))
                ->setTimezone($paris)
                ->format('G');
            return $categorie . ' vers ' . $heure . ' h';
        }

        return null;
    }

    /** @return array{disponible: false, raison: string} */
    private function echec(string $raison, int $statut, ?string $message = null): array
    {
        $contexte = ['raison' => $raison, 'statut' => $statut];
        if ($message !== null && $message !== '') {
            $contexte['message'] = $message;
        }
        $this->logger?->log('warning', 'meteo indisponible', $contexte);

        return ['disponible' => false, 'raison' => $raison];
    }
}
