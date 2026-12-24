<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « case » : une confirmation cochée. */
final class CaseACocher implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        if (!empty($action['si_surveille']) && $contexte->surveilles() === []) {
            return true;
        }

        return ($reponse['coche'] ?? false) === true;
    }

    /** @return array<string, mixed> */
    public static function nettoyer(array $action, array $reponse): array
    {
        $reponse['coche'] = ($reponse['coche'] ?? false) === true;

        return $reponse;
    }
}
