<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « scan_unites » : chargement tout pointé, remise toutes traitées. */
final class ScanUnites implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        // Remise : un colis remis mais ignoré par le serveur ne bloque jamais la preuve.
        if (($action['mode'] ?? '') !== 'chargement' && !empty($reponse['ignorees'])) {
            return true;
        }
        if (($action['mode'] ?? '') === 'chargement') {
            foreach ($contexte->unites as $unite) {
                if (($unite['statut'] ?? null) === 'attendu') {
                    return false;
                }
            }

            return true;
        }
        $remises = 0;
        foreach ($contexte->unites as $unite) {
            $statut = (string) ($unite['statut'] ?? '');
            if ($statut === 'manquant') {
                continue;
            }
            if (!in_array($statut, ['livre', 'refuse', 'avarie', 'retour'], true)) {
                return false;
            }
            if (($statut === 'refuse' || $statut === 'avarie')
                && trim((string) ($unite['motif'] ?? '')) === '' && trim((string) ($unite['note'] ?? '')) === '') {
                return false;
            }
            if ($statut === 'livre') {
                $remises++;
            }
        }

        return $remises > 0;
    }
}
