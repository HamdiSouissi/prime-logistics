<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * V1.7.0.4 — Code d'une palette (SSCC). Même règle qu'en JavaScript (`livraison/sscc.js`),
 * appliquée au scan, à la saisie, à l'ajout et à l'import, seulement pour la nature « palette ».
 */
final class CodePalette
{
    public static function normaliser(string $code, string $nature): string
    {
        if ($nature !== 'palette') {
            return $code;
        }
        // Certains lecteurs placent un caractère de contrôle (FNC1) devant le code.
        $code = (string) preg_replace('/[\x00-\x1F\x7F]/', '', $code);
        $propre = (string) preg_replace('/\s+/u', '', $code);
        $propre = (string) preg_replace('/^\]C1/', '', $propre);
        $propre = (string) preg_replace('/^\(00\)/', '00', $propre);
        if (preg_match('/^\d+$/', $propre) !== 1) {
            return trim($code);
        }

        return strlen($propre) === 20 && str_starts_with($propre, '00') ? substr($propre, 2) : $propre;
    }
}
