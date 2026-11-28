<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Accès aux lieux de référence, avec la même normalisation que le carnet local. */
final class Landmarks
{
    /** @return list<array<string, mixed>> */
    public static function all(): array
    {
        $file = dirname(__DIR__, 2) . '/config/landmarks.php';
        if (!is_file($file)) {
            return [];
        }
        $loader = require $file;

        return is_callable($loader) ? (array) $loader() : [];
    }

    /**
     * Correspondance par début de mot, tous mots de la requête, dans n'importe quel ordre.
     * @return array<string, mixed>|null
     */
    public static function match(string $query): ?array
    {
        $words = self::words($query);
        if ($words === []) {
            return null;
        }

        $best = null;
        $bestScore = -1;
        foreach (self::all() as $landmark) {
            $keys = [];
            foreach ([$landmark['label'] ?? '', $landmark['secondary'] ?? '', ...(array) ($landmark['aliases'] ?? [])] as $value) {
                $keys[] = Abbreviations::normalize((string) $value);
            }
            $key = implode(' ', $keys);
            $candidates = array_values(array_filter(explode(' ', $key), static fn (string $word): bool => $word !== ''));
            $matched = 0;
            foreach ($words as $word) {
                if (in_array($word, $candidates, true)) {
                    $matched += 2;
                } elseif (array_filter($candidates, static fn (string $candidate): bool => str_starts_with($candidate, $word)) !== []) {
                    $matched += 1;
                }
            }
            if ($matched !== count($words) * 2) {
                continue;
            }
            $specificity = count($words) * 10 + mb_strlen((string) ($landmark['label'] ?? ''), 'UTF-8');
            if ($specificity > $bestScore) {
                $bestScore = $specificity;
                $best = $landmark;
            }
        }

        return $best;
    }

    /** @return list<string> */
    private static function words(string $query): array
    {
        return array_values(array_filter(
            explode(' ', Abbreviations::normalize($query)),
            static fn (string $word): bool => $word !== ''
        ));
    }
}
