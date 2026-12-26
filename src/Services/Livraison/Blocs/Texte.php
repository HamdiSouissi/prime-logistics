<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « texte » : un champ non vide. */
final class Texte implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        return trim((string) ($reponse['texte'] ?? '')) !== '';
    }
}
