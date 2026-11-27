<?php
declare(strict_types=1);

namespace PrimeLogistics\Security;

use InvalidArgumentException;

/** Validations serveur avec messages lisibles en français. */
final class Validator
{
    /** Texte court obligatoire (adresse, libellé, requête). */
    public static function text(mixed $value, string $field, int $maxLength, int $minLength = 1): string
    {
        if (!is_string($value)) {
            throw new InvalidArgumentException(sprintf('%s doit être du texte.', $field));
        }

        $value = trim($value);
        $length = mb_strlen($value, 'UTF-8');

        if ($length < $minLength) {
            throw new InvalidArgumentException(sprintf('%s ne peut pas être vide.', $field));
        }
        if ($length > $maxLength) {
            throw new InvalidArgumentException(sprintf(
                '%s ne doit pas dépasser %d caractères.',
                $field,
                $maxLength
            ));
        }

        return $value;
    }

    public static function latitude(mixed $value, string $field = 'Latitude'): float
    {
        return self::numberInRange($value, $field, -90.0, 90.0);
    }

    public static function longitude(mixed $value, string $field = 'Longitude'): float
    {
        return self::numberInRange($value, $field, -180.0, 180.0);
    }

    private static function numberInRange(mixed $value, string $field, float $min, float $max): float
    {
        if (!is_int($value) && !is_float($value)) {
            throw new InvalidArgumentException(sprintf('%s doit être un nombre.', $field));
        }

        $number = (float) $value;
        if (!is_finite($number) || $number < $min || $number > $max) {
            throw new InvalidArgumentException(sprintf(
                '%s doit être comprise entre %s et %s.',
                $field,
                (string) $min,
                (string) $max
            ));
        }

        return $number;
    }
}
