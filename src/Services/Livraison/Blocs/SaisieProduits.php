<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « saisie_produits » : une ligne saisie ou « aucun ». */
final class SaisieProduits implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        if (($reponse['aucun'] ?? false) === true) {
            return true;
        }
        foreach ($contexte->lignes as $ligne) {
            if (($ligne['type'] ?? null) === 'perime') {
                return true;
            }
        }

        return false;
    }
}
