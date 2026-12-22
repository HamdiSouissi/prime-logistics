<?php

declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\Abbreviations;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;
use PrimeLogistics\Support\HttpMultiClientInterface;

/**
 * V1.6.1 : localisation stricte des adresses d'un fichier importé.
 * IGN d'abord (en parallèle), Photon si l'IGN n'a rien d'exact, Nominatim
 * seulement pour la recherche approfondie d'une seule ligne.
 * La position du dépôt n'est jamais envoyée : elle ne doit pas influencer le résultat.
 */
final class LocalisationImportService
{
    public const LOT_MAX = 10;
    private const SCORE_MIN = 0.80;
    private const ECART_FICHIER_M = 300.0;
    private const OPTIONS_MAX = 5;
    private const CACHE_TTL = 604800;
    private const DEFAULT_IGN_URL = 'https://data.geopf.fr/geocodage/search';

    /** Mots sans poids dans la comparaison de deux noms de rue. */
    private const MOTS_VIDES = ['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'aux', 'au', 'et'];
    private const TYPES_VOIE = [
        'r' => 'rue', 'av' => 'avenue', 'ave' => 'avenue', 'bd' => 'boulevard', 'bvd' => 'boulevard', 'boul' => 'boulevard',
        'pl' => 'place', 'ch' => 'chemin', 'che' => 'chemin', 'rte' => 'route', 'imp' => 'impasse', 'all' => 'allee',
        'sq' => 'square', 'crs' => 'cours', 'fbg' => 'faubourg', 'fg' => 'faubourg', 'qu' => 'quai', 'st' => 'saint', 'ste' => 'sainte',
    ];

    /** @param array<string, mixed> $config Sections `ign`, `photon`, `nominatim`, `search`. */
    public function __construct(
        private readonly HttpMultiClientInterface $multi,
        private readonly HttpClientInterface $http,
        private readonly FileCache $cache,
        private readonly GlobalThrottle $throttle,
        private readonly array $config
    ) {
    }

    /**
     * @param list<array{cle: string, adresse: string, lat: ?float, lng: ?float}> $lignes
     * @return list<array<string, mixed>>
     */
    public function localiser(array $lignes, bool $approfondie = false): array
    {
        $ign = $this->interroger('ign', $lignes);

        // Photon seulement pour les lignes sans résultat exact de l'IGN.
        $sansExact = [];
        foreach ($lignes as $index => $ligne) {
            if ($this->exact(self::decouper($ligne['adresse']), $ign[$index] ?? []) === null) {
                $sansExact[$index] = $ligne;
            }
        }
        $photon = $sansExact === [] ? [] : $this->interroger('photon', $sansExact);

        $reponses = [];
        foreach ($lignes as $index => $ligne) {
            $attendu = self::decouper($ligne['adresse']);
            $resultats = $ign[$index] ?? null;
            $autres = $photon[$index] ?? null;
            $enPanne = $resultats === null && ($autres === null);
            $tous = array_merge($resultats ?? [], $autres ?? []);
            if ($approfondie && count($lignes) === 1 && $this->exact($attendu, $tous) === null) {
                $nominatim = $this->nominatim($ligne['adresse']);
                if ($nominatim !== null) {
                    $enPanne = false;
                    $tous = array_merge($tous, $nominatim);
                }
            }
            $reponses[] = ['cle' => $ligne['cle']] + $this->classer($attendu, $ligne, $tous, $enPanne);
        }

        return $reponses;
    }

    /**
     * Découpe une adresse écrite à la main.
     * @return array{numero: string, rue: list<string>, cp: string, ville: string}
     */
    public static function decouper(string $adresse): array
    {
        $texte = trim((string) preg_replace('/\s+/u', ' ', $adresse));
        $cp = '';
        $ville = '';
        if (preg_match('/^(.*)\b(\d{5})\b\s*,?\s*(.*)$/u', $texte, $m) === 1) {
            $texte = trim($m[1], " ,;-");
            $cp = $m[2];
            $ville = trim($m[3], " ,;-");
        } elseif (str_contains($texte, ',')) {
            $parties = explode(',', $texte);
            $ville = trim((string) array_pop($parties));
            $texte = trim(implode(' ', $parties));
        }
        $ville = trim((string) preg_replace('/\b(cedex|france)\b.*$/iu', '', $ville), " ,;-");
        $numero = '';
        if (preg_match('/^(\d{1,4})\s*(bis|ter|quater|b|t)?\b[\s,]*(.*)$/iu', trim($texte, ' ,'), $m) === 1) {
            $suffixe = strtolower($m[2]);
            $suffixe = ['b' => 'bis', 't' => 'ter'][$suffixe] ?? $suffixe;
            $numero = ((int) $m[1]) . $suffixe;
            $texte = $m[3];
        }

        return ['numero' => $numero, 'rue' => self::motsRue($texte), 'cp' => $cp, 'ville' => Abbreviations::normalize(str_replace('-', ' ', $ville))];
    }

    /** @return list<string> */
    private static function motsRue(string $rue): array
    {
        $mots = [];
        foreach (explode(' ', Abbreviations::normalize(str_replace(['-', "'", '’'], ' ', $rue))) as $mot) {
            $mot = self::TYPES_VOIE[$mot] ?? $mot;
            if ($mot !== '' && !in_array($mot, self::MOTS_VIDES, true)) {
                $mots[] = $mot;
            }
        }
        sort($mots);

        return $mots;
    }

    private static function cp(string $cp): string
    {
        return $cp === '75116' ? '75016' : $cp;
    }

    private static function memeVille(string $a, string $b): bool
    {
        $nettoyer = static fn (string $v): string => trim((string) preg_replace('/\s*\d+.*$/', '', $v));

        return $a !== '' && $b !== '' && $nettoyer($a) === $nettoyer($b);
    }

    /**
     * Zone compatible : même code postal ; même département pour une simple option ;
     * sans code postal dans le fichier, même ville.
     * @param array{numero: string, rue: list<string>, cp: string, ville: string} $attendu
     * @param array<string, mixed> $r
     */
    private static function zoneCompatible(array $attendu, array $r, bool $stricte): bool
    {
        if ($attendu['cp'] !== '') {
            if ($r['cp'] === '') {
                return !$stricte && self::memeVille($attendu['ville'], $r['ville_n']);
            }

            return $stricte
                ? self::cp($r['cp']) === self::cp($attendu['cp'])
                : substr($r['cp'], 0, 2) === substr($attendu['cp'], 0, 2);
        }
        if ($attendu['ville'] === '') {
            return true;
        }

        return self::memeVille($attendu['ville'], $r['ville_n']);
    }

    /**
     * @param array{numero: string, rue: list<string>, cp: string, ville: string} $attendu
     * @param list<array<string, mixed>>|null $resultats
     * @return array<string, mixed>|null
     */
    private function exact(array $attendu, ?array $resultats): ?array
    {
        if ($attendu['numero'] === '' || $attendu['rue'] === [] || ($attendu['cp'] === '' && $attendu['ville'] === '')) {
            return null;
        }
        foreach ($resultats ?? [] as $r) {
            if ($r['numero'] === $attendu['numero']
                && $r['rue'] === $attendu['rue']
                && self::zoneCompatible($attendu, $r, true)
                && $r['score'] >= self::SCORE_MIN
            ) {
                return $r;
            }
        }

        return null;
    }

    /**
     * @param array{numero: string, rue: list<string>, cp: string, ville: string} $attendu
     * @param array{cle: string, adresse: string, lat: ?float, lng: ?float} $ligne
     * @param list<array<string, mixed>> $resultats
     * @return array<string, mixed>
     */
    private function classer(array $attendu, array $ligne, array $resultats, bool $enPanne): array
    {
        $fichier = $ligne['lat'] !== null && $ligne['lng'] !== null
            ? ['lat' => $ligne['lat'], 'lng' => $ligne['lng']]
            : null;
        $exact = $this->exact($attendu, $resultats);

        $options = [];
        $candidats = $exact !== null ? array_merge([$exact], $resultats) : $resultats;
        foreach ($candidats as $r) {
            if (!self::zoneCompatible($attendu, $r, false)) {
                continue;
            }
            $precision = self::precision($r);
            // Rue sans rapport avec le fichier : jamais proposée.
            if ($precision !== 'ville' && $attendu['rue'] !== [] && array_intersect($attendu['rue'], $r['rue']) === []) {
                continue;
            }
            foreach ($options as $gardee) {
                if ($gardee['adresse'] === $r['adresse']
                    || AddressSearchService::distanceMeters($gardee['lat'], $gardee['lng'], $r['lat'], $r['lng']) < 25) {
                    continue 2;
                }
            }
            $options[] = [
                'adresse' => $r['adresse'],
                'ville' => trim($r['cp'] . ' ' . $r['ville']),
                'lat' => $r['lat'],
                'lng' => $r['lng'],
                'precision' => $precision,
                'exact' => $exact !== null && $r === $exact,
            ];
        }
        // Meilleure précision d'abord, l'ordre des fournisseurs est conservé ensuite.
        $rang = ['numero' => 0, 'rue' => 1, 'ville' => 2];
        usort($options, static fn (array $a, array $b): int => [$a['exact'] ? 0 : 1, $rang[$a['precision']]] <=> [$b['exact'] ? 0 : 1, $rang[$b['precision']]]);
        $options = array_slice($options, 0, self::OPTIONS_MAX);

        $reponse = static fn (string $statut, array $extra = []): array => $extra + [
            'statut' => $statut, 'options' => $options, 'raison' => null, 'position' => null, 'precision' => $options[0]['precision'] ?? null,
        ];

        if ($exact !== null) {
            $position = ['lat' => $exact['lat'], 'lng' => $exact['lng'], 'adresse' => $exact['adresse']];
            if ($fichier !== null) {
                $ecart = AddressSearchService::distanceMeters($fichier['lat'], $fichier['lng'], $exact['lat'], $exact['lng']);
                if ($ecart > self::ECART_FICHIER_M) {
                    $options = [
                        ['adresse' => $ligne['adresse'], 'ville' => 'Position du fichier', 'lat' => $fichier['lat'], 'lng' => $fichier['lng'], 'precision' => 'numero', 'exact' => false, 'libelle' => 'Position du fichier'],
                        ['adresse' => $exact['adresse'], 'ville' => trim($exact['cp'] . ' ' . $exact['ville']), 'lat' => $exact['lat'], 'lng' => $exact['lng'], 'precision' => 'numero', 'exact' => true, 'libelle' => 'Adresse trouvée'],
                    ];

                    return ['statut' => 'douteuse', 'options' => $options, 'precision' => 'numero', 'position' => null,
                        'raison' => 'La position du fichier est à ' . str_replace('.', ',', (string) round($ecart / 1000, 1)) . ' km de l’adresse'];
                }
                $position = ['lat' => $fichier['lat'], 'lng' => $fichier['lng'], 'adresse' => $exact['adresse']];
            }

            return $reponse('trouvee', ['position' => $position]);
        }

        // Pas d'adresse exacte : les coordonnées du fichier font foi.
        if ($fichier !== null) {
            return $reponse('trouvee', ['position' => $fichier + ['adresse' => $ligne['adresse']]]);
        }
        if ($enPanne) {
            return $reponse('erreur', ['raison' => 'recherche indisponible']);
        }
        if ($options === []) {
            return $reponse('introuvable', ['raison' => 'introuvable']);
        }
        $raison = match (true) {
            $attendu['numero'] === '' => 'numéro manquant',
            $options[0]['precision'] === 'ville' => 'ville trouvée seulement',
            $options[0]['precision'] === 'rue' => 'numéro introuvable',
            default => 'adresse à confirmer',
        };

        return $reponse('douteuse', ['raison' => $raison]);
    }

    /** @param array<string, mixed> $r */
    private static function precision(array $r): string
    {
        if ($r['numero'] !== '') {
            return 'numero';
        }

        return $r['rue'] !== [] ? 'rue' : 'ville';
    }

    /**
     * Interroge un fournisseur en parallèle ; seules les réponses réussies sont mises en cache.
     * @param array<int, array{cle: string, adresse: string, lat: ?float, lng: ?float}> $lignes
     * @return array<int, list<array<string, mixed>>|null> null : service en panne.
     */
    private function interroger(string $source, array $lignes): array
    {
        $sortie = [];
        $requetes = [];
        foreach ($lignes as $index => $ligne) {
            $cle = 'localisation-v1|' . $source . '|' . mb_strtolower(trim($ligne['adresse']), 'UTF-8');
            $cache = $this->cache->get($cle);
            if (is_array($cache)) {
                $sortie[$index] = $cache;
                continue;
            }
            $requetes[$index] = [
                'url' => $source === 'ign' ? $this->urlIgn($ligne['adresse']) : AddressSearchService::photonUrl($ligne['adresse'], null, 5, $this->config),
                'headers' => ['User-Agent: ' . $this->userAgent(), 'Accept-Language: fr'],
                'timeout' => (int) ($this->config[$source]['timeout'] ?? 8),
            ];
        }
        if ($requetes === []) {
            return $sortie;
        }
        $this->throttle->wait('import_' . $source, 0.2);
        $reponses = $this->multi->getMany($requetes);
        foreach (array_keys($requetes) as $index) {
            $brut = $reponses[(string) $index] ?? $reponses[$index] ?? ['status' => 0, 'body' => ''];
            $analyse = self::analyser((string) $brut['body'], (int) $brut['status'], $source);
            $sortie[$index] = $analyse;
            if ($analyse !== null) {
                $cle = 'localisation-v1|' . $source . '|' . mb_strtolower(trim($lignes[$index]['adresse']), 'UTF-8');
                $this->cache->set($cle, $analyse, self::CACHE_TTL);
            }
        }

        return $sortie;
    }

    private function urlIgn(string $adresse): string
    {
        $base = rtrim((string) ($this->config['ign']['base_url'] ?? self::DEFAULT_IGN_URL), '/');
        $parametres = ['q' => $adresse, 'index' => 'address', 'limit' => '5'];
        $cle = trim((string) ($this->config['ign']['api_key'] ?? ''));
        if ($cle !== '') {
            $parametres['api_key'] = $cle;
        }

        return $base . '?' . http_build_query($parametres);
    }

    private function userAgent(): string
    {
        return (string) ($this->config['search']['user_agent'] ?? 'PrimeLogistics/0.1 (address search)');
    }

    /** @return list<array<string, mixed>>|null */
    private static function analyser(string $corps, int $statut, string $source): ?array
    {
        $json = $statut >= 200 && $statut < 300 ? json_decode($corps, true) : null;
        if (!is_array($json) || !is_array($json['features'] ?? null)) {
            return null;
        }
        $resultats = [];
        foreach ($json['features'] as $feature) {
            $coords = $feature['geometry']['coordinates'] ?? null;
            $p = $feature['properties'] ?? null;
            if (!is_array($coords) || !is_array($p) || !isset($coords[0], $coords[1])) {
                continue;
            }
            $texte = static fn (string $champ): string => trim(is_array($p[$champ] ?? null) ? (string) ($p[$champ][0] ?? '') : (string) ($p[$champ] ?? ''));
            $type = $texte('type');
            $numero = $texte('housenumber');
            $rue = $texte('street');
            if ($rue === '' && in_array($type, ['street', 'locality'], true)) {
                $rue = $texte('name');
            }
            // Un commerce (Photon) n'est retenu que s'il porte une adresse : jamais un nom de magasin seul.
            $ville = $texte('city') !== '' ? $texte('city') : ($type === 'municipality' || $type === 'city' ? $texte('name') : '');
            if ($rue === '' && !in_array($type, ['municipality', 'city'], true)) {
                continue;
            }
            $resultats[] = self::resultat($numero, $rue, $texte('postcode'), $ville, (float) $coords[1], (float) $coords[0], $source === 'ign' ? (float) ($p['score'] ?? 0) : 1.0);
        }

        return $resultats;
    }

    /** @return array<string, mixed> */
    private static function resultat(string $numero, string $rue, string $cp, string $ville, float $lat, float $lng, float $score): array
    {
        $numeroNormalise = self::decouper(trim($numero . ' x'))['numero'];
        $voie = trim($numero . ' ' . $rue);
        $lieu = trim($cp . ' ' . $ville);

        return [
            'numero' => $numeroNormalise,
            'rue' => self::motsRue($rue),
            'cp' => $cp,
            'ville' => $ville,
            'ville_n' => Abbreviations::normalize(str_replace('-', ' ', $ville)),
            'adresse' => $voie === '' ? $lieu : ($lieu === '' ? $voie : $voie . ', ' . $lieu),
            'lat' => $lat,
            'lng' => $lng,
            'score' => $score,
        ];
    }

    /** @return list<array<string, mixed>>|null */
    private function nominatim(string $adresse): ?array
    {
        $c = (array) ($this->config['nominatim'] ?? []);
        $base = rtrim((string) ($c['base_url'] ?? 'https://nominatim.openstreetmap.org'), '/');
        $this->throttle->wait('nominatim', max(1.0, (float) ($c['global_min_interval_s'] ?? 1.0)));
        $reponse = $this->http->get(
            $base . '/search?' . http_build_query(['format' => 'jsonv2', 'q' => $adresse, 'limit' => '3', 'addressdetails' => '1', 'countrycodes' => 'fr']),
            ['User-Agent: ' . (string) ($c['user_agent'] ?? $this->userAgent()), 'Accept-Language: fr'],
            (int) ($c['timeout'] ?? 8)
        );
        $statut = (int) ($reponse['status'] ?? 0);
        $lignes = $statut >= 200 && $statut < 300 ? json_decode((string) ($reponse['body'] ?? ''), true) : null;
        if (!is_array($lignes)) {
            return null;
        }
        $resultats = [];
        foreach ($lignes as $ligne) {
            $a = is_array($ligne['address'] ?? null) ? $ligne['address'] : [];
            if (!isset($ligne['lat'], $ligne['lon'])) {
                continue;
            }
            $resultats[] = self::resultat(
                (string) ($a['house_number'] ?? ''),
                (string) ($a['road'] ?? $a['pedestrian'] ?? ''),
                (string) ($a['postcode'] ?? ''),
                (string) ($a['city'] ?? $a['town'] ?? $a['village'] ?? ''),
                (float) $ligne['lat'],
                (float) $ligne['lon'],
                1.0
            );
        }

        return $resultats;
    }
}
