<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « remise_surveillee » : chaque bac surveillé remis a son réceptionnaire et sa signature. */
final class RemiseSurveillee implements Bloc
{
    public static function valider(array $action): void
    {
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        foreach ($contexte->surveilles() as $unite) {
            if (($unite['statut'] ?? null) !== 'livre') {
                continue;
            }
            $bac = $reponse['bacs'][(string) ($unite['id'] ?? '')] ?? null;
            if (!is_array($bac)) {
                return false;
            }
            if (!empty($action['confirmation']) && (empty($bac['scelle']) || empty($bac['main_propre']))) {
                return false;
            }
            if (trim((string) ($bac['nom'] ?? '')) === '' || trim((string) ($bac['qualite'] ?? '')) === '') {
                return false;
            }
            if (!empty($action['signature']) && !Signature::satisfait($action, $bac, $contexte)) {
                return false;
            }
        }

        return true;
    }

    /** @return array<string, mixed> */
    public static function nettoyer(array $action, array $reponse): array
    {
        $bacs = [];
        foreach (is_array($reponse['bacs'] ?? null) ? array_slice($reponse['bacs'], 0, 100, true) : [] as $id => $bac) {
            if (!is_array($bac)) {
                continue;
            }
            $propre = ['scelle' => !empty($bac['scelle']), 'main_propre' => !empty($bac['main_propre'])];
            foreach (['nom' => 120, 'qualite' => 60, 'media_id' => 36, 'signe_le' => 40, 'code' => 64] as $cle => $max) {
                if (is_string($bac[$cle] ?? null) && trim($bac[$cle]) !== '') {
                    $propre[$cle] = mb_substr(trim($bac[$cle]), 0, $max);
                }
            }
            $bacs[(string) $id] = $propre;
        }
        $reponse['bacs'] = $bacs;

        return $reponse;
    }
}
