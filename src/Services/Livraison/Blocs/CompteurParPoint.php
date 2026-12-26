<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « compteur_par_point » : une quantité pour chaque arrêt de la tournée. */
final class CompteurParPoint implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        $min = (int) ($action['min'] ?? 0);
        if ($contexte->arretsTournee === []) {
            return false;
        }
        foreach ($contexte->arretsTournee as $arretId) {
            if (!array_key_exists($arretId, $reponse) || !is_numeric($reponse[$arretId])) {
                return false;
            }
            if ((int) $reponse[$arretId] < $min) {
                return false;
            }
        }

        return true;
    }
}
