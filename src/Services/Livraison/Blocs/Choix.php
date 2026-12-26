<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « choix » : une des options proposées. */
final class Choix implements Bloc
{
    public static function valider(array $action): void
    {
        if (!is_array($action['options'] ?? null) || $action['options'] === []) {
            throw new \InvalidArgumentException('Choix sans option : ' . ($action['code'] ?? ''));
        }
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        return in_array($reponse['valeur'] ?? null, array_column((array) ($action['options'] ?? []), 'code'), true);
    }
}
