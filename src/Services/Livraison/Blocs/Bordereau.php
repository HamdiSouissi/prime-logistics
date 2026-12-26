<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/**
 * V1.7.0.5 — Bloc « bordereau » : aucune saisie terrain, porte les réglages
 * d'envoi du bordereau de collecte (`envoi_email`, `photos_pdf`).
 */
final class Bordereau implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        return true;
    }
}
