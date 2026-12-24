<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « mesure » : une température comparée à un seuil, avec photo et décision au-delà. */
final class Mesure implements Bloc
{
    public const VALEUR_MIN = -60.0;
    public const VALEUR_MAX = 60.0;
    public const SEUIL_MIN = -40.0;
    public const SEUIL_MAX = 25.0;

    public static function valider(array $action): void
    {
        $seuil = $action['seuil_max'] ?? null;
        $maximum = isset($action['zone']) ? 40.0 : self::SEUIL_MAX;
        if (!is_numeric($seuil) || (float) $seuil < self::SEUIL_MIN || (float) $seuil > $maximum) {
            throw new \InvalidArgumentException('Seuil de température invalide : ' . ($action['code'] ?? ''));
        }
    }

    /** Hors plage : au-dessus du maximum, ou sous le minimum s'il existe (bornes acceptées). */
    public static function horsPlage(array $action, float $valeur): bool
    {
        return $valeur > round((float) ($action['seuil_max'] ?? 0), 1)
            || (isset($action['seuil_min']) && $valeur < round((float) $action['seuil_min'], 1));
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        // Par zone : rien n'est exigé sans bac de cette zone à cet arrêt (manquants exclus).
        if (isset($action['zone']) && !$contexte->aZone((string) $action['zone'])) {
            return true;
        }
        if (!empty($action['peut_absent']) && ($reponse['absent'] ?? false) === true) {
            return true;
        }
        $valeur = self::valeur($reponse['valeur'] ?? null);
        // Zone facultative : elle peut rester vide ; une valeur hors plage exige note, décision et photo.
        if (isset($action['zone']) && empty($action['obligatoire']) && ($valeur === null || !self::horsPlage($action, $valeur))) {
            return true;
        }
        if ($valeur === null) {
            return false;
        }
        if (!empty($action['photo_obligatoire']) && !Photo::satisfait($action, $reponse, $contexte)) {
            return false;
        }
        if (!self::horsPlage($action, $valeur)) {
            return true;
        }
        $note = trim((string) ($reponse['note'] ?? ''));
        if (empty($action['decision'])) {
            return $note !== '';
        }
        $decision = $reponse['decision'] ?? null;
        // Par zone (V1.7.0.3) : note et décision dans les deux cas.
        if (isset($action['zone'])) {
            return in_array($decision, ['refuse', 'accepte'], true) && $note !== '';
        }

        return $decision === 'refuse' || ($decision === 'reserve' && $note !== '');
    }

    /** Une valeur douteuse est retirée (jamais de refus d'une preuve). @return array<string, mixed> */
    public static function nettoyer(array $action, array $reponse): array
    {
        if (array_key_exists('valeur', $reponse)) {
            $valeur = self::valeur($reponse['valeur']);
            if ($valeur === null) {
                unset($reponse['valeur']);
            } else {
                $reponse['valeur'] = $valeur;
            }
        }
        if (isset($reponse['decision']) && !in_array($reponse['decision'], ['reserve', 'refuse', 'accepte'], true)) {
            unset($reponse['decision']);
        }
        if (isset($reponse['note'])) {
            $note = is_string($reponse['note']) ? mb_substr(trim($reponse['note']), 0, 200) : '';
            $reponse['note'] = $note;
        }

        return $reponse;
    }

    /** Valeur arrondie à une décimale, ou null hors bornes. */
    public static function valeur(mixed $brut): ?float
    {
        if (!is_int($brut) && !is_float($brut)) {
            return null;
        }
        $v = round((float) $brut, 1);

        return $v >= self::VALEUR_MIN && $v <= self::VALEUR_MAX ? $v : null;
    }
}
