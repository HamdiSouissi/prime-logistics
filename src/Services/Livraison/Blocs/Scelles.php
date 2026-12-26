<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « scelles » : l'état du scellé de chaque bac de l'arrêt. */
final class Scelles implements Bloc
{
    public const ETATS = ['intact', 'rompu', 'absent'];
    public const DECISIONS = ['refuse', 'accepte'];

    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        foreach ($contexte->unites as $unite) {
            if (($unite['statut'] ?? null) === 'manquant') {
                continue;
            }
            $bac = Contexte::bacSaisi($reponse['bacs'] ?? null, $unite);
            if (!is_array($bac) || !in_array($bac['etat'] ?? null, self::ETATS, true)) {
                return false;
            }
            if ($bac['etat'] !== 'intact'
                && (trim((string) ($bac['note'] ?? '')) === '' || !in_array($bac['decision'] ?? null, self::DECISIONS, true))) {
                return false;
            }
        }

        return true;
    }

    /** Une valeur douteuse est retirée. @return array<string, mixed> */
    public static function nettoyer(array $action, array $reponse): array
    {
        $bacs = [];
        foreach (is_array($reponse['bacs'] ?? null) ? array_slice($reponse['bacs'], 0, 500, true) : [] as $id => $bac) {
            if (!is_array($bac) || !in_array($bac['etat'] ?? null, self::ETATS, true)) {
                continue;
            }
            $propre = ['etat' => $bac['etat']];
            if (in_array($bac['decision'] ?? null, self::DECISIONS, true)) {
                $propre['decision'] = $bac['decision'];
            }
            if (is_string($bac['note'] ?? null) && trim($bac['note']) !== '') {
                $propre['note'] = mb_substr(trim($bac['note']), 0, 200);
            }
            if (is_string($bac['code'] ?? null) && trim($bac['code']) !== '') {
                $propre['code'] = mb_substr(trim($bac['code']), 0, 64);
            }
            $bacs[(string) $id] = $propre;
        }
        $reponse['bacs'] = $bacs;

        return $reponse;
    }
}
