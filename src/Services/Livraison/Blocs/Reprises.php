<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « reprises » : bacs vides et retours repris sur place (jamais exigé). */
final class Reprises implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public static function nettoyer(array $action, array $reponse): array
    {
        $retours = [];
        foreach (is_array($reponse['retours'] ?? null) ? $reponse['retours'] : [] as $code) {
            if (is_string($code) && trim($code) !== '') {
                $retours[] = mb_substr(trim($code), 0, 64);
            }
        }

        return [
            'vides' => max(0, min(999, (int) (is_numeric($reponse['vides'] ?? null) ? $reponse['vides'] : 0))),
            'retours' => array_slice(array_values(array_unique($retours)), 0, 100),
        ];
    }
}
