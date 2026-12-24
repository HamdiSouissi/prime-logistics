<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « quai » : le numéro de quai, 1 à 10 caractères. */
final class Quai implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        $numero = is_string($reponse['numero'] ?? null) ? trim($reponse['numero']) : '';

        return $numero !== '' && mb_strlen($numero) <= 10;
    }
}
