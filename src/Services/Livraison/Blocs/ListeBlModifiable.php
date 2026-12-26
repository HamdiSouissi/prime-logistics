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

        if ($nombre === 0) {
            return empty($action['obligatoire']);
        }

        return self::refusRespecte($action, $contexte);
    }

    /** Après un refus pour température (action « refus »), une ligne au moins porte le motif prévu. */
    private static function refusRespecte(array $action, Contexte $contexte): bool
    {
        $refus = $action['refus'] ?? null;
        if (!is_array($refus)) {
            return true;
        }
        $reponsesEtape = $contexte->reponses[(string) ($refus['etape'] ?? '')] ?? [];
        $refuse = false;
        foreach (is_array($reponsesEtape) ? $reponsesEtape : [] as $reponse) {
            $refuse = $refuse || (is_array($reponse) && ($reponse['decision'] ?? null) === 'refuse');
        }
        if (!$refuse) {
            return true;
        }
        foreach ($contexte->lignes as $ligne) {
            if (($ligne['type'] ?? null) === 'bl' && ($ligne['motif'] ?? null) === ($refus['motif'] ?? null)) {
                return true;
            }
        }

        return false;
    }
}
