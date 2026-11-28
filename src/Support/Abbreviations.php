<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Normalisation tolérante des requêtes d'adresse, sans accent ni casse. */
final class Abbreviations
{
    /** @return array<string, string> */
    public static function all(): array
    {
        $file = dirname(__DIR__, 2) . '/config/abbreviations.php';
        if (!is_file($file)) {
            return [];
        }
        $loader = require $file;

        return is_callable($loader) ? (array) $loader() : [];
    }

    /** Minuscules, accents retirés, abréviations développées, espaces simplifiés. */
    public static function normalize(string $text): string
    {
        $text = (string) preg_replace('/\s+/u', ' ', mb_strtolower(trim($text), 'UTF-8'));
        $transliterated = (string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $text);
        $plain = strtolower(trim(preg_replace('/[^a-z0-9 ]/u', ' ', $transliterated) ?? ''));
        $plain = (string) preg_replace('/\s+/', ' ', $plain);

        $words = [];
        foreach (explode(' ', $plain) as $word) {
            if ($word === '') {
                continue;
            }
            $words[] = self::all()[$word] ?? $word;
        }

        return trim(implode(' ', $words));
    }

    /** Découpe en mots utiles pour une correspondance dans n'importe quel ordre. */
    /** @return list<string> */
    public static function words(string $text): array
    {
        $normalized = self::normalize($text);

        return $normalized === '' ? [] : array_values(array_unique(explode(' ', $normalized)));
    }
}
