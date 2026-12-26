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
        $mode = (string) ($action['mode'] ?? '');
        // Remise / enlèvement : une unité ignorée par le serveur ne bloque jamais la preuve.
        if (!in_array($mode, ['chargement', 'depot'], true) && !empty($reponse['ignorees'])) {
            return true;
        }
        if ($mode === 'chargement') {
            foreach ($contexte->unites as $unite) {
                if (($unite['statut'] ?? null) === 'attendu') {
                    return false;
                }
            }

            return true;
        }
        if ($mode === 'depot') {
            foreach ($contexte->unites as $unite) {
                if (($unite['statut'] ?? null) !== 'collecte') {
                    continue;
                }
                if (!in_array($unite['depot_etat'] ?? null, ['decharge', 'remis_tiers', 'introuvable'], true)) {
                    return false;
                }
            }

            return true;
        }
        if ($mode === 'enlevement') {
            $enlevees = 0;
            foreach ($contexte->unites as $unite) {
                $statut = (string) ($unite['statut'] ?? '');
                if ($statut === 'manquant') {
                    continue;
                }
                if ($statut !== 'collecte') {
                    return false;
                }
                $enlevees++;
            }

            return $enlevees > 0;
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
