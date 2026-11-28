<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\Abbreviations;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use RuntimeException;

/**
 * Géocodage après validation explicite uniquement (Entrée ou « Utiliser « … » »).
 * Photon est tenté d'abord ; Nominatim n'est appelé que s'il échoue ou ne
 * renvoie aucun résultat. Aucun appel ici pendant la frappe.
 */
final class ExplicitAddressResolver
{
    private const CACHE_PREFIX = 'explicit:v1:';
    private const DEFAULT_LIMIT = 5;
    private const DEFAULT_TIMEOUT = 10;

    /** @param array<string, mixed> $config Sections `photon`, `nominatim` et `search`. */
    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly FileCache $cache,
        private readonly GlobalThrottle $throttle,
        private readonly array $config
    ) {
    }

    /**
     * @param array{lat: float, lng: float}|null $depot
     * @return array{results: list<array<string, mixed>>, source: string, cached: bool}
     */
    public function resolve(string $query, ?array $depot): array
    {
        $query = trim($query);
        if ($query === '') {
            throw new RuntimeException('Saisissez une adresse.');
        }

        $cacheKey = self::CACHE_PREFIX . Abbreviations::normalize($query) . '|' . self::zone($depot);
        $cached = $this->cache->get($cacheKey);
        if (is_array($cached) && isset($cached['results']) && is_array($cached['results'])) {
            return [
                'results' => $cached['results'],
                'source' => (string) ($cached['source'] ?? 'photon'),
                'cached' => true,
            ];
        }

        $photon = $this->fromPhoton($query, $depot);
        if ($photon !== []) {
            $payload = ['results' => $photon, 'source' => 'photon'];
            $this->cache->set(
                $cacheKey,
                $payload,
                (int) ($this->configPhoton()['cache_ttl'] ?? 86400)
            );

            return ['results' => $photon, 'source' => 'photon', 'cached' => false];
        }

        $nominatim = $this->fromNominatim($query, $depot);
        if ($nominatim === []) {
            throw new RuntimeException('Adresse introuvable. Vérifiez la saisie ou posez le point sur la carte.');
        }

        $payload = ['results' => $nominatim, 'source' => 'nominatim'];
        $this->cache->set(
            $cacheKey,
            $payload,
            (int) ($this->configNominatim()['cache_ttl'] ?? 2592000)
        );

        return ['results' => $nominatim, 'source' => 'nominatim', 'cached' => false];
    }

    /** @return array<string, mixed> */
    private function configPhoton(): array
    {
        return is_array($this->config['photon'] ?? null) ? $this->config['photon'] : [];
    }

    /** @return array<string, mixed> */
    private function configNominatim(): array
    {
        return is_array($this->config['nominatim'] ?? null) ? $this->config['nominatim'] : [];
    }

    /** @param array{lat: float, lng: float}|null $depot */
    private static function zone(?array $depot): string
    {
        return $depot === null
            ? 'none'
            : round($depot['lat'], 2) . ',' . round($depot['lng'], 2);
    }

    /**
     * @param array{lat: float, lng: float}|null $depot
     * @return list<array<string, mixed>>
     */
    private function fromPhoton(string $query, ?array $depot): array
    {
        $configuration = $this->configPhoton();
        $this->throttle->wait(
            'photon_explicit',
            max(0.2, (float) ($configuration['global_min_interval_s'] ?? 0.2))
        );

        $url = AddressSearchService::photonUrl($query, $depot, self::DEFAULT_LIMIT, $this->config);
        if (mb_stripos($query, 'parma') !== false || str_contains(Abbreviations::normalize($query), 'parme')) {
            // Centre de Parma relevé sur Photon (10,3295 / 44,8077) ; le bbox
            // évite les homonymes de Basilicanova ou Soragna.
            $url .= '&bbox=10.24,44.72,10.42,44.89';
        }

        $response = $this->http->get(
            $url,
            [
                'User-Agent: ' . (string) ($configuration['user_agent'] ?? 'PrimeLogistics/0.1 (address search)'),
                'Accept-Language: ' . (string) ($configuration['language'] ?? 'fr'),
            ],
            (int) ($configuration['timeout'] ?? self::DEFAULT_TIMEOUT)
        );

        return AddressSearchService::parse((string) ($response['body'] ?? ''), (int) ($response['status'] ?? 0), 'photon') ?? [];
    }

    /**
     * @param array{lat: float, lng: float}|null $depot
     * @return list<array<string, mixed>>
     */
    private function fromNominatim(string $query, ?array $depot): array
    {
        $configuration = $this->configNominatim();
        $base = rtrim((string) ($configuration['base_url'] ?? 'https://nominatim.openstreetmap.org'), '/');
        $parameters = [
            'format' => 'jsonv2',
            'q' => $query,
            'limit' => (string) max(1, min(5, (int) ($configuration['limit'] ?? 3))),
            'addressdetails' => '0',
        ];
        $countries = trim((string) ($configuration['countrycodes'] ?? 'fr,it'));
        if ($countries !== '') {
            $parameters['countrycodes'] = $countries;
        }
        if ($depot !== null) {
            $parameters['viewbox'] = sprintf(
                '%s,%s,%s,%s',
                $depot['lng'] - 10,
                $depot['lat'] + 10,
                $depot['lng'] + 10,
                $depot['lat'] - 10
            );
        }

        // Un appel global maximum par seconde, quelle que soit la configuration locale.
        $this->throttle->wait('nominatim', max(1.0, (float) ($configuration['global_min_interval_s'] ?? 1.0)));
        $response = $this->http->get(
            $base . '/search?' . http_build_query($parameters),
            [
                'User-Agent: ' . (string) ($configuration['user_agent'] ?? 'PrimeLogistics/0.1 (contact@exemple.com)'),
                'Accept-Language: ' . (string) ($configuration['language'] ?? 'fr'),
            ],
            (int) ($configuration['timeout'] ?? self::DEFAULT_TIMEOUT)
        );
        if ((int) ($response['status'] ?? 0) >= 400) {
            return [];
        }
        $rows = json_decode((string) ($response['body'] ?? ''), true);
        if (!is_array($rows)) {
            return [];
        }

        $results = [];
        foreach ($rows as $row) {
            if (!is_array($row) || !isset($row['lat'], $row['lon'])) {
                continue;
            }
            $parts = array_map('trim', explode(',', (string) ($row['display_name'] ?? '')));
            $label = trim((string) ($row['name'] ?? ''));
            if ($label === '' && $parts !== []) {
                $label = array_shift($parts);
            }
            $postcode = '';
            $city = '';
            foreach ($parts as $part) {
                if ($postcode === '' && preg_match('/^\d{4,6}$/', $part)) {
                    $postcode = $part;
                    continue;
                }
                if ($city === '' && preg_match('/^(Parma|Milano|Torino|Firenze|Napoli|Genova|Roma|Venezia|Bologna|Modena)$/iu', $part)) {
                    $city = $part;
                }
            }
            $secondary = trim($postcode . ' ' . $city, ' ');
            $results[] = [
                'label' => $label,
                'secondary' => $secondary,
                'lat' => (float) $row['lat'],
                'lng' => (float) $row['lon'],
                'source' => 'nominatim',
            ];
        }

        return $results;
    }
}
