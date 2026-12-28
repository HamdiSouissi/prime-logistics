<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/**
 * Palette et génération de couleurs uniques pour les tournées types (V1.7.2).
 * Même palette côté serveur et côté client (`bureau-format.js`).
 * Toutes les couleurs sont choisies pour rester lisibles avec un chiffre blanc dessus.
 */
final class CouleursTournees
{
    /** @var list<string> */
    public const PALETTE = [
        '#D11F2B', // rouge vif
        '#0A66D6', // bleu roi
        '#1E8238', // vert franc
        '#B86B00', // ambre foncé
        '#7A46E5', // violet
        '#007A87', // sarcelle
        '#C2256B', // framboise
        '#3F51B5', // indigo
        '#8F4F00', // terre cuite
        '#16795A', // émeraude
        '#005F99', // bleu pétrole
        '#9E1C47', // bordeaux
        '#5C7000', // olive
        '#6E3A8F', // prune
        '#B83A1E', // vermillon
        '#006E7F', // cyan profond
        '#3E6B1E', // vert forêt
        '#8E3E7E', // magenta sombre
        '#2B4C8C', // bleu marine
        '#7C4722', // brun chaud
        '#0D6E6E', // lagon
        '#A61E4D', // carmin
        '#4338CA', // bleu-violet
        '#9A5B00', // ocre
    ];

    /** @var array<int, bool> cache positif par instance PDO */
    private static array $colonneCache = [];

    /** Indique si la colonne `tournees_types.couleur` (migration 033) existe sur cette base. */
    public static function colonnePresente(\PDO $pdo): bool
    {
        $cle = spl_object_id($pdo);
        if (isset(self::$colonneCache[$cle])) {
            return true;
        }
        try {
            $stmt = $pdo->query(
                "SELECT 1 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE()
                   AND TABLE_NAME = 'tournees_types'
                   AND COLUMN_NAME = 'couleur'
                 LIMIT 1"
            );
            $presente = $stmt !== false && $stmt->fetchColumn() !== false;
            if ($presente) {
                self::$colonneCache[$cle] = true;
            }

            return $presente;
        } catch (\Throwable) {
            return false;
        }
    }

    /** Angle d'or en degrés pour répartir les teintes générées au-delà de la palette. */
    private const ANGLE_OR = 137.50776405003785;

    /** Normalise une couleur hexadécimale `#RRGGBB` en majuscules, ou renvoie null. */
    public static function normaliser(?string $couleur): ?string
    {
        if ($couleur === null) {
            return null;
        }
        $valeur = strtoupper(trim($couleur));

        return preg_match('/^#[0-9A-F]{6}$/', $valeur) === 1 ? $valeur : null;
    }

    /**
     * Renvoie la première couleur non utilisée parmi la palette, puis génère des
     * couleurs par angle d'or en garantissant l'absence de collision avec `$utilisees`.
     *
     * @param list<string|null> $utilisees
     */
    public static function prochaineCouleur(array $utilisees): string
    {
        $prises = [];
        foreach ($utilisees as $c) {
            $norm = self::normaliser(is_string($c) ? $c : null);
            if ($norm !== null) {
                $prises[$norm] = true;
            }
        }
        foreach (self::PALETTE as $candidate) {
            if (!isset($prises[$candidate])) {
                return $candidate;
            }
        }
        for ($i = 0; $i < 10000; $i++) {
            $candidate = self::couleurAngleOr($i);
            if (!isset($prises[$candidate])) {
                return $candidate;
            }
        }

        return self::PALETTE[0];
    }

    /** Couleur déterministe pour un index donné (palette puis angle d'or). */
    public static function couleurPourIndex(int $index): string
    {
        $idx = max(0, $index);
        if ($idx < count(self::PALETTE)) {
            return self::PALETTE[$idx];
        }

        return self::couleurAngleOr($idx - count(self::PALETTE));
    }

    /** Génère une couleur HSL saturée et suffisamment sombre pour un texte blanc. */
    public static function couleurAngleOr(int $rang): string
    {
        $teinte = fmod(23.0 + $rang * self::ANGLE_OR, 360.0);
        if ($teinte < 0.0) {
            $teinte += 360.0;
        }
        // Saturation et luminosité alternées légèrement pour mieux distinguer les teintes voisines.
        $saturation = ($rang % 3 === 0) ? 0.72 : (($rang % 3 === 1) ? 0.64 : 0.78);
        $luminosite = ($rang % 2 === 0) ? 0.36 : 0.43;

        return self::hslVersHex($teinte, $saturation, $luminosite);
    }

    private static function hslVersHex(float $h, float $s, float $l): string
    {
        $c = (1.0 - abs(2.0 * $l - 1.0)) * $s;
        $hp = $h / 60.0;
        $x = $c * (1.0 - abs(fmod($hp, 2.0) - 1.0));
        $m = $l - $c / 2.0;

        if ($hp < 1.0) {
            [$r1, $g1, $b1] = [$c, $x, 0.0];
        } elseif ($hp < 2.0) {
            [$r1, $g1, $b1] = [$x, $c, 0.0];
        } elseif ($hp < 3.0) {
            [$r1, $g1, $b1] = [0.0, $c, $x];
        } elseif ($hp < 4.0) {
            [$r1, $g1, $b1] = [0.0, $x, $c];
        } elseif ($hp < 5.0) {
            [$r1, $g1, $b1] = [$x, 0.0, $c];
        } else {
            [$r1, $g1, $b1] = [$c, 0.0, $x];
        }

        $r = (int) max(0, min(255, round(($r1 + $m) * 255.0)));
        $g = (int) max(0, min(255, round(($g1 + $m) * 255.0)));
        $b = (int) max(0, min(255, round(($b1 + $m) * 255.0)));

        return sprintf('#%02X%02X%02X', $r, $g, $b);
    }
}
