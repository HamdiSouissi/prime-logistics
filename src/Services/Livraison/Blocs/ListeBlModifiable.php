<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « liste_bl_modifiable » : chaque écart porte un motif. */
final class ListeBlModifiable implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        $nombre = 0;
        foreach ($contexte->lignes as $ligne) {
            if (($ligne['type'] ?? null) !== 'bl') {
                continue;
            }
            $nombre++;
            $initiale = $ligne['qte_initiale'] ?? null;
            $finale = (int) ($ligne['qte_finale'] ?? 0);
            if ($initiale === null || $finale === (int) $initiale) {
                continue;
            }
            $motif = trim((string) ($ligne['motif'] ?? ''));
            if ($motif === '' || ($motif === 'Autre' && trim((string) ($ligne['note'] ?? '')) === '')) {
                return false;
            }
        }

        return $nombre > 0;
    }
}
