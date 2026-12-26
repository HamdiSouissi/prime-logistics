<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/**
 * V1.7.0.6 — Bloc « compteur » : 1 à 12 lignes, 1 ou 2 colonnes nommées, maximum 1 à 999.
 * Compteur libre : ne touche ni aux consignes ni aux soldes.
 */
final class Compteur implements Bloc
{
    public const LIGNES_MAX = 12;
    public const COLONNES_MAX = 2;
    public const VALEUR_MAX = 999;

    public static function valider(array $action): void
    {
        $lignes = $action['lignes'] ?? null;
        if (!is_array($lignes) || $lignes === [] || count($lignes) > self::LIGNES_MAX) {
            throw new \InvalidArgumentException('Lignes de compteur invalides : ' . ($action['code'] ?? ''));
        }
        $codes = [];
        $libelles = [];
        foreach ($lignes as $ligne) {
            $code = (string) ($ligne['code'] ?? '');
            $libelle = trim((string) ($ligne['libelle'] ?? ''));
            $cle = mb_strtolower($libelle, 'UTF-8');
            if (preg_match('/^[a-z0-9_]{1,40}$/', $code) !== 1 || isset($codes[$code])
                || $libelle === '' || mb_strlen($libelle, 'UTF-8') > 40 || isset($libelles[$cle])) {
                throw new \InvalidArgumentException('Ligne de compteur invalide ou en double : ' . $libelle);
            }
            $codes[$code] = true;
            $libelles[$cle] = true;
        }
        $colonnes = $action['colonnes'] ?? null;
        if (!is_array($colonnes) || $colonnes === [] || count($colonnes) > self::COLONNES_MAX) {
            throw new \InvalidArgumentException('Colonnes de compteur invalides : ' . ($action['code'] ?? ''));
        }
        foreach ($colonnes as $col) {
            if (!is_string($col) || trim($col) === '' || mb_strlen(trim($col), 'UTF-8') > 24) {
                throw new \InvalidArgumentException('Nom de colonne de compteur invalide.');
            }
        }
        $max = $action['max'] ?? self::VALEUR_MAX;
        if (!is_int($max) || $max < 1 || $max > self::VALEUR_MAX) {
            throw new \InvalidArgumentException('Maximum de compteur invalide.');
        }
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        if (($reponse['aucun'] ?? false) === true) {
            return true;
        }
        $nbColonnes = is_array($action['colonnes'] ?? null) ? max(1, min(self::COLONNES_MAX, count($action['colonnes']))) : 1;
        $max = max(1, min(self::VALEUR_MAX, (int) ($action['max'] ?? self::VALEUR_MAX)));
        foreach (self::lignes($reponse, $nbColonnes, $max) as $valeurs) {
            foreach ($valeurs as $v) {
                if ($v > 0) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Quantités nettoyées par code de ligne : liste d'entiers de 0 à $max (1 ou 2 colonnes).
     *
     * @return array<string, list<int>>
     */
    public static function lignes(array $reponse, int $nbColonnes = 2, int $max = self::VALEUR_MAX): array
    {
        $out = [];
        $brutes = is_array($reponse['lignes'] ?? null) ? $reponse['lignes'] : [];
        foreach ($brutes as $code => $val) {
            if (preg_match('/^[a-z0-9_]{1,40}$/', (string) $code) !== 1) {
                continue;
            }
            $vals = [];
            if (is_array($val)) {
                $liste = array_values($val);
                for ($i = 0; $i < $nbColonnes; $i++) {
                    $v = $liste[$i] ?? 0;
                    $vals[] = is_numeric($v) ? max(0, min($max, (int) $v)) : 0;
                }
            } elseif (is_numeric($val)) {
                $vals[] = max(0, min($max, (int) $val));
                for ($i = 1; $i < $nbColonnes; $i++) {
                    $vals[] = 0;
                }
            } else {
                continue;
            }
            $out[(string) $code] = $vals;
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public static function nettoyer(array $action, array $reponse): array
    {
        $nbColonnes = is_array($action['colonnes'] ?? null) ? max(1, min(self::COLONNES_MAX, count($action['colonnes']))) : 1;
        $max = max(1, min(self::VALEUR_MAX, (int) ($action['max'] ?? self::VALEUR_MAX)));
        if (array_key_exists('lignes', $reponse)) {
            $reponse['lignes'] = self::lignes($reponse, $nbColonnes, $max);
        }
        if (array_key_exists('aucun', $reponse)) {
            $reponse['aucun'] = (bool) $reponse['aucun'];
        }

        return $reponse;
    }
}
