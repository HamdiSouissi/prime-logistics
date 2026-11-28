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
        $accents = [
            'à' => 'a', 'â' => 'a', 'ä' => 'a', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
            'î' => 'i', 'ï' => 'i', 'ô' => 'o', 'ö' => 'o', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
            'ç' => 'c', 'ñ' => 'n', 'œ' => 'oe', 'æ' => 'ae', '’' => '', "'" => '',
        ];
        $plain = strtr($text, $accents);
        $plain = strtolower(trim(preg_replace('/[^a-z0-9 ]/', ' ', $plain) ?? ''));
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

    /** Développe les abréviations multi-mots (les plus longues d'abord), sans écraser le reste. */
    public static function expand(string $text): string
    {
        $normalized = self::normalize($text);
        $map = self::all();
        uksort($map, static fn (string $a, string $b): int => mb_strlen($b, 'UTF-8') <=> mb_strlen($a, 'UTF-8'));

        $expanded = $normalized;
        foreach ($map as $key => $value) {
            if (str_contains($key, ' ')) {
                $expanded = str_replace($key, (string) $value, $expanded);
            }
        }

        return trim((string) preg_replace('/\s+/', ' ', $expanded));
    }

    /** Découpe en mots utiles pour une correspondance dans n'importe quel ordre. */
    /** @return list<string> */
    public static function words(string $text): array
    {
        $normalized = self::normalize($text);

        return $normalized === '' ? [] : array_values(array_unique(explode(' ', $normalized)));
    }
}
