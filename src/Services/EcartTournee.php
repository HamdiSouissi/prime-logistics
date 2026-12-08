<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/**
 * V1.3.x — Écart d'une tournée par rapport à sa prévision figée au départ.
 * Une seule règle pour En direct (live.today), l'Historique et l'export.
 *
 * - Référence figée = depart_reel + duree_prevue_s (durée TOTALE prévue envoyée par
 *   le téléphone au départ : conduite + arrêts + chargement) + pauses terminées
 *   (+ pause en cours : une pause n'est jamais un retard).
 * - Projection = fin réelle si la tournée est terminée, sinon fin_prevue (fin projetée
 *   envoyée par le téléphone avec chaque position).
 * - Écart (min) = projection − référence ; > 0 = en retard, < 0 = en avance.
 */
final class EcartTournee
{
    /**
     * @param array<string, mixed> $tournee ligne `tournees` (depart_reel, duree_prevue_s, fin_prevue, fin_reelle)
     */
    public static function minutes(array $tournee, int $pausesTermineesS = 0, ?string $pauseEnCoursDepuis = null, ?int $maintenant = null): ?int
    {
        $reference = self::referenceFin($tournee, $pausesTermineesS);
        if ($reference === null) {
            return null;
        }
        $finReelle = self::secondes($tournee['fin_reelle'] ?? null);
        if ($finReelle === null && $pauseEnCoursDepuis !== null) {
            $debutPause = self::secondes($pauseEnCoursDepuis);
            if ($debutPause !== null) {
                $reference += max(0, ($maintenant ?? time()) - $debutPause);
            }
        }
        $projection = $finReelle ?? self::secondes($tournee['fin_prevue'] ?? null);
        if ($projection === null) {
            return null;
        }

        return (int) round(($projection - $reference) / 60);
    }

    /** Fin prévue figée (horodatage Unix), ou null si le départ ou la durée manquent. */
    public static function referenceFin(array $tournee, int $pausesTermineesS = 0): ?int
    {
        $depart = self::secondes($tournee['depart_reel'] ?? null);
        $duree = (int) ($tournee['duree_prevue_s'] ?? 0);
        if ($depart === null || $duree <= 0) {
            return null;
        }

        return $depart + $duree + max(0, $pausesTermineesS);
    }

    private static function secondes(mixed $dateHeure): ?int
    {
        if (!is_string($dateHeure) || trim($dateHeure) === '') {
            return null;
        }
        $ts = strtotime($dateHeure);

        return $ts === false ? null : $ts;
    }
}
