<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Prépare une requête de secours : rue + code postal ou rue + ville, sans mots parasites. */
final class AddressQuerySimplifier
{
    private const STREET = 'rues?|avenues?|av|crs|cours?|boulevard|bd|places?|route|chemin|impasse|all[ée]es?|quai|voie|square|gare|halle|mus[ée]e|parc|port|dock|zone|cit[ée]';
    private const CITY = 'lyon|paris|marseille|lille|bordeaux|toulouse|nantes|rennes|nice|milano|roma|torino';
    private const NOISE = '/\b(?:livraisons?|destinataire|client|chez|pour|code|digicode|interphone|appartement|appart|b[aâ]timent|[eé]tage|porte|escalier|r[eé]sidence)\b/iu';

    /** Renvoie la requête simplifiée, ou la requête d'origine si aucun raccourci sûr n'est possible. */
    public function simplify(string $query): string
    {
        $query = trim((string) preg_replace('/\s+/u', ' ', (string) preg_replace(self::NOISE, ' ', $query)));
        if ($query === '') {
            return '';
        }

        $streetPattern = '/\b(?:' . self::STREET . ')\b/iu';
        if (preg_match($streetPattern, $query, $match, PREG_OFFSET_CAPTURE) !== 1) {
            return $query;
        }

        $prefix = substr($query, 0, (int) $match[0][1]);
        $house = preg_match('/(?:\s|^)(\d{1,5})\s*$/u', $prefix, $numberMatch) === 1
            ? $numberMatch[1]
            : '';
        $tail = substr($query, (int) $match[0][1]);

        $postalPattern = '/\b\d{5}\b/u';
        if (preg_match($postalPattern, $tail, $postalMatch, PREG_OFFSET_CAPTURE) === 1) {
            $postal = (string) $postalMatch[0][0];
            $streetPart = substr($tail, 0, (int) $postalMatch[0][1]);
            $afterPostal = substr($tail, (int) $postalMatch[0][1] + strlen($postal));
            // La ville après le code postal est redondante ; une ville dans le nom de rue est conservée.
            $afterPostal = (string) preg_replace('/\b(?:' . self::CITY . ')\b/iu', ' ', $afterPostal);
            $simplified = trim($house . ' ' . $streetPart . ' ' . $postal . ' ' . $afterPostal);
        } else {
            $simplified = trim($house . ' ' . $tail);
        }

        $simplified = trim((string) preg_replace('/\s+/u', ' ', $simplified));

        return $simplified !== '' && $simplified !== $query ? $simplified : $query;
    }
}
