<?php
declare(strict_types=1);

namespace PrimeLogistics;

use RuntimeException;

/** Charge la configuration une seule fois et l'expose par clé pointée. */
final class Config
{
    /** @var array<string, mixed> */
    private static array $values = [];

    /** Charge un fichier de configuration PHP retournant un tableau. */
    public static function load(string $path): void
    {
        if (!is_file($path)) {
            throw new RuntimeException('Fichier de configuration introuvable.');
        }

        $loaded = require $path;
        if (!is_array($loaded)) {
            throw new RuntimeException('La configuration doit retourner un tableau.');
        }

        self::$values = $loaded;
    }

    /** @return array<string, mixed> */
    public static function all(): array
    {
        return self::$values;
    }

    /** Lit une valeur imbriquée, par exemple « ai.groq.model ». */
    public static function get(string $key, mixed $default = null): mixed
    {
        $value = self::$values;

        foreach (explode('.', $key) as $segment) {
            if (!is_array($value) || !array_key_exists($segment, $value)) {
                return $default;
            }
            $value = $value[$segment];
        }

        return $value;
    }
}
