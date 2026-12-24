<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Un type d'action de protocole : sa forme et ce qui la rend satisfaite. */
interface Bloc
{
    /**
     * @param array<string, mixed> $action
     * @throws \InvalidArgumentException si l'action est mal formée
     */
    public static function valider(array $action): void;

    /**
     * @param array<string, mixed> $action
     * @param array<string, mixed> $reponse
     */
    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool;
}
