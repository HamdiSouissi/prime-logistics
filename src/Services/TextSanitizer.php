<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Nettoie une liste collée avant tout envoi à un service d'IA externe. */
final class TextSanitizer
{
    private const EMAIL = '/[\p{L}0-9._%+\-]+@[\p{L}0-9.\-]+\.[\p{L}]{2,}/u';
    private const PHONE_FR = '/(?:\+33[\s.\-]?)?(?:0[1-9](?:[\s.\-]?\d{2}){4})\b/u';
    private const PHONE_IT = '/(?:\+39[\s.\-]?)?(?:3\d{2}[\s.\-]?\d{6,7}|0\d{1,4}[\s.\-]?\d{5,8})\b/u';
    private const ACCESS_CODE = '/\b(?:code|digicode|interphone)\b[^,;]*/iu';
    private const PERSON = '/\b(?:Mme|M\.?|Mlle|Monsieur|Madame|Dr|Prof)\s+[A-ZÀ-Ÿ][\p{L}\'-]*(?:\s+[A-ZÀ-Ÿ][\p{L}\'-]*)?/u';
    private const LABEL = '/\b(?:livraisons?|destinataire|client|pour)\s*[:\-]?/iu';
    private const STREET = '/\b(rues?|avenues?|av|crs|cours?|boulevard|bd|places?|route|chemin|impasse|all[ée]es?|quai|voie|square|gare|halle|mus[ée]e|parc|port|dock|zone|cit[ée])\b/iu';
    private const POSTAL_CODE = '/\b\d{5}\b/u';
    private const HOUSE_NUMBER = '/\b\d{1,5}\b/u';

    /**
     * Ne conserve que les lignes contenant un élément d'adresse, sans donnée personnelle.
     *
     * @return string Lignes propres, séparées par un saut de ligne.
     */
    public function clean(string $text): string
    {
        $normalized = str_replace(["\r\n", "\r", "\t"], ["\n", "\n", ' '], $text);
        $segments = preg_split('/\n+|;|\s\/\s|\s+-\s+/u', $normalized) ?: [];
        $kept = [];

        foreach ($segments as $segment) {
            $line = $this->stripPersonalData($segment);
            $line = trim((string) preg_replace('/\s+/u', ' ', $line), " \t\n\r\0\x0B,;:-");
            if ($line !== '' && $this->hasAddressPart($line)) {
                $kept[] = $line;
            }
        }

        return implode("\n", array_values(array_unique($kept)));
    }

    /** Supprime courriels, téléphones, codes d'accès et noms de personnes. */
    public function stripPersonalData(string $line): string
    {
        $patterns = [self::EMAIL, self::PHONE_FR, self::PHONE_IT, self::ACCESS_CODE, self::PERSON, self::LABEL];
        foreach ($patterns as $pattern) {
            $line = (string) preg_replace($pattern, ' ', $line);
        }

        return $line;
    }

    /** Une ligne sans numéro, sans code postal et sans type de voie n'est pas une adresse. */
    private function hasAddressPart(string $line): bool
    {
        if (preg_match(self::POSTAL_CODE, $line) === 1) {
            return true;
        }
        if (preg_match(self::STREET, $line) === 1) {
            return true;
        }

        return preg_match(self::HOUSE_NUMBER, $line) === 1
            && preg_match('/\b(?:lyon|paris|marseille|lille|bordeaux|toulouse|nantes|rennes|nice|milano|roma|torino)\b/iu', $line) === 1;
    }
}
