<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * V1.7.0.5 — Codes courts des unités de collecte (« EN-XXXXX ») et extraction
 * des réserves rattachées à une unité depuis le texte du défaut.
 * Logique miroir dans `public/assets/js/livraison/code-collecte.js`.
 */
final class CodeCollecte
{
    public const PREFIXE = 'EN-';
    public const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    public const LONGUEUR = 5;

    /** Génère un code aléatoire sûr « EN-XXXXX » (hors ligne possible). */
    public static function generer(): string
    {
        $max = strlen(self::ALPHABET) - 1;
        $code = self::PREFIXE;
        for ($i = 0; $i < self::LONGUEUR; $i++) {
            $code .= self::ALPHABET[random_int(0, $max)];
        }

        return $code;
    }

    /**
     * Génère un code qui n'existe pas encore dans la table donnée (ou selon le prédicat).
     *
     * @param callable(string): bool $existe
     */
    public static function genererUnique(callable $existe): string
    {
        for ($i = 0; $i < 40; $i++) {
            $code = self::generer();
            if (!$existe($code)) {
                return $code;
            }
        }

        return self::generer() . '-' . random_int(2, 99);
    }

    /**
     * Normalise une saisie manuelle pour une activité collecte :
     * accepte les minuscules et les 5 caractères sans « EN- ».
     */
    public static function normaliser(string $brut): string
    {
        $propre = trim((string) preg_replace('/[\x00-\x1F\x7F]+/', '', $brut));
        if ($propre === '') {
            return '';
        }
        $haut = strtoupper($propre);
        if (preg_match('/^EN-[' . self::ALPHABET . ']{5}(?:-\d+)?$/', $haut) === 1) {
            return $haut;
        }
        if (preg_match('/^[' . self::ALPHABET . ']{5}(?:-\d+)?$/', $haut) === 1) {
            return self::PREFIXE . $haut;
        }
        // Accepte aussi les exemples ou saisies commençant par « en- » en minuscules.
        if (str_starts_with($haut, self::PREFIXE)) {
            return $haut;
        }

        return $propre;
    }

    /**
     * Retrouve les codes d'unités de l'arrêt cités dans le texte du défaut et donne
     * à chacun sa description. Aucun code cité => global uniquement.
     *
     * @param list<string> $codes codes des unités de l'arrêt
     * @return array{global: string, par_unite: array<string, string>}
     */
    public static function extraireDefautsParUnite(string $texte, array $codes): array
    {
        $propre = trim($texte);
        if ($propre === '' || $codes === []) {
            return ['global' => $propre, 'par_unite' => []];
        }

        // Codes triés du plus long au plus court pour que « EN-XXXXX-2 » passe avant « EN-XXXXX ».
        $uniques = array_values(array_unique(array_filter(array_map('trim', $codes), static fn (string $c): bool => $c !== '')));
        usort($uniques, static fn (string $a, string $b): int => strlen($b) <=> strlen($a));
        if ($uniques === []) {
            return ['global' => $propre, 'par_unite' => []];
        }

        $canoniques = [];
        foreach ($uniques as $c) {
            $canoniques[strtoupper($c)] = $c;
        }
        $motif = '/(?<![A-Za-z0-9_-])(' . implode('|', array_map(static fn (string $c): string => preg_quote($c, '/'), $uniques)) . ')(?![A-Za-z0-9_-])/i';
        if (preg_match_all($motif, $propre, $captures, PREG_OFFSET_CAPTURE) === 0) {
            return ['global' => $propre, 'par_unite' => []];
        }

        $trouves = $captures[1];
        $global = self::nettoyerSegment(substr($propre, 0, (int) $trouves[0][1]));
        $parUnite = [];
        $nb = count($trouves);
        for ($i = 0; $i < $nb; $i++) {
            $cle = $canoniques[strtoupper((string) $trouves[$i][0])] ?? (string) $trouves[$i][0];
            $debut = (int) $trouves[$i][1] + strlen((string) $trouves[$i][0]);
            $fin = $i + 1 < $nb ? (int) $trouves[$i + 1][1] : strlen($propre);
            $desc = self::nettoyerSegment(substr($propre, $debut, $fin - $debut));
            if (isset($parUnite[$cle])) {
                if ($desc !== '') {
                    $parUnite[$cle] = $parUnite[$cle] !== '' ? $parUnite[$cle] . ' · ' . $desc : $desc;
                }
            } else {
                $parUnite[$cle] = $desc;
            }
        }

        return ['global' => $global, 'par_unite' => $parUnite];
    }

    private static function nettoyerSegment(string $segment): string
    {
        $s = (string) preg_replace('/^[\s:–—-]+/u', '', $segment);
        $s = (string) preg_replace('/[\s;–—-]+$/u', '', $s);

        return trim($s);
    }
}
