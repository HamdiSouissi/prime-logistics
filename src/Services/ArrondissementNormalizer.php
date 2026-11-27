<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Convertit les arrondissements en code postal certain : Lyon 2 → 69002 Lyon. */
final class ArrondissementNormalizer
{
    private const CITIES = [
        'lyon'      => ['prefix' => '690', 'max' => 9],
        'paris'     => ['prefix' => '750', 'max' => 20],
        'marseille' => ['prefix' => '130', 'max' => 16],
    ];

    private const PATTERN = '/(?<![\p{L}\p{N}])(lyon|paris|marseille)\s*(\d{1,2})(?:\s*(?:èmes|emes|ème|ère|ere|er|è|e))?(?![\p{L}\p{N}])/iu';

    /** Normalise toutes les formes reconnues, sans toucher aux codes postaux déjà présents. */
    public function normalize(string $value): string
    {
        return (string) preg_replace_callback(self::PATTERN, function (array $match): string {
            $code = $this->postalCode($match[1], (int) $match[2]);

            return $code === null ? $match[0] : $code . ' ' . ucfirst(mb_strtolower($match[1], 'UTF-8'));
        }, $value);
    }

    /** @return list<string> Codes postaux dérivés de façon certaine du texte source. */
    public function derivedPostalCodes(string $value): array
    {
        preg_match_all(self::PATTERN, $value, $matches, PREG_SET_ORDER);
        $codes = [];

        foreach ($matches as $match) {
            $code = $this->postalCode($match[1], (int) $match[2]);
            if ($code !== null && !in_array($code, $codes, true)) {
                $codes[] = $code;
            }
        }

        return $codes;
    }

    private function postalCode(string $city, int $arrondissement): ?string
    {
        $definition = self::CITIES[mb_strtolower($city, 'UTF-8')] ?? null;
        if ($definition === null || $arrondissement < 1 || $arrondissement > $definition['max']) {
            return null;
        }

        return $definition['prefix'] . str_pad((string) $arrondissement, 2, '0', STR_PAD_LEFT);
    }
}
