<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « attente » : de l'arrivée au début du déchargement. Rien à saisir. */
final class Attente implements Bloc
{
    public static function valider(array $action): void
    {
        $alerte = $action['alerte_min'] ?? 45;
        if (!is_int($alerte) || $alerte < 15 || $alerte > 180) {
            throw new \InvalidArgumentException('Seuil d’attente invalide : de 15 à 180 minutes.');
        }
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        return true;
    }
}
