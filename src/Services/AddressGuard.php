<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** Refuse une adresse dont les nombres ou les mots n'existent pas dans le texte source nettoyé. */
final class AddressGuard
{
    private const ABBREVIATIONS = [
        'crs' => 'cours', 'av' => 'avenue', 'pl' => 'place', 'bd' => 'boulevard',
        'rte' => 'route', 'st' => 'saint', 'ste' => 'sainte',
    ];

    private readonly ArrondissementNormalizer $normalizer;

    public function __construct(?ArrondissementNormalizer $normalizer = null)
    {
        $this->normalizer = $normalizer ?? new ArrondissementNormalizer();
    }

    /** Une adresse est acceptée si ses nombres et ses mots sont déjà présents dans la source. */
    public function isValid(string $address, string $source): bool
    {
        $address = trim($address);
        if ($address === '' || mb_strlen($address) > 200) {
            return false;
        }

        preg_match_all('/\d+/u', $address, $addressNumbers);
        preg_match_all('/\d+/u', $source, $sourceNumbers);
        $available = array_flip(array_merge(
            $sourceNumbers[0],
            $this->normalizer->derivedPostalCodes($source)
        ));

        foreach (array_unique($addressNumbers[0]) as $number) {
            if (!isset($available[$number])) {
                return false;
            }
        }

        $sourceWords = $this->normalize($source);
        foreach ($this->words($address) as $word) {
            if (!str_contains($sourceWords, $word)) {
                return false;
            }
        }

        return true;
    }

    /** @return list<string> */
    private function words(string $value): array
    {
        $tokens = preg_split('/[^\p{L}\p{N}]+/u', $this->normalize($value)) ?: [];

        return array_values(array_filter(
            $tokens,
            static fn (string $token): bool => mb_strlen($token, 'UTF-8') >= 3 && preg_match('/\p{L}/u', $token) === 1
        ));
    }

    /** Minuscules, sans accents ni ponctuation, avec abréviations étendues. */
    private function normalize(string $value): string
    {
        $value = mb_strtolower($value, 'UTF-8');
        $value = strtr($value, [
            'à' => 'a', 'â' => 'a', 'ä' => 'a', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
            'î' => 'i', 'ï' => 'i', 'ô' => 'o', 'ö' => 'o', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
            'ç' => 'c', 'œ' => 'oe', 'æ' => 'ae',
        ]);
        $value = (string) preg_replace('/[^\p{L}\p{N}]+/u', ' ', $value);

        return trim((string) preg_replace_callback('/\p{L}+/u', static function (array $match): string {
            return self::ABBREVIATIONS[$match[0]] ?? $match[0];
        }, $value));
    }
}
