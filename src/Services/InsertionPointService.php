<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/**
 * V1.6 — Insertion la moins coûteuse d'un point dans une tournée, avec la matrice OSRM existante.
 * Appelé AVANT d'ouvrir la transaction de déplacement. OSRM indisponible : null (le point va à la fin).
 */
final class InsertionPointService
{
    public function __construct(private readonly ?RoutingProvider $routing)
    {
    }

    /**
     * @param array{lat: float, lng: float}|null $depart  dernière position connue ou dernier arrêt fait (null = pas de départ)
     * @param list<array{lat: float, lng: float}> $restants arrêts restants, dans l'ordre
     * @param array{lat: float, lng: float} $nouveau
     * @return int|null index d'insertion parmi les restants (0..n), null si indéterminé
     */
    public function meilleurIndex(?array $depart, array $restants, array $nouveau): ?int
    {
        if ($this->routing === null || $restants === []) {
            return $restants === [] ? 0 : null;
        }
        $points = [];
        $offset = 0;
        if ($depart !== null) {
            $points[] = $depart;
            $offset = 1;
        }
        foreach ($restants as $r) {
            $points[] = $r;
        }
        $points[] = $nouveau;
        $idxNouveau = count($points) - 1;
        try {
            $matrice = $this->routing->matrix($points);
        } catch (\Throwable) {
            return null;
        }
        $d = $matrice['durations'] ?? null;
        if (!is_array($d)) {
            return null;
        }
        $n = count($restants);
        $meilleur = null;
        $meilleurCout = INF;
        for ($k = 0; $k <= $n; $k++) {
            // Insertion entre le prédécesseur et le successeur (indices dans $points).
            $pred = $k === 0 ? ($offset === 1 ? 0 : null) : $offset + $k - 1;
            $succ = $k === $n ? null : $offset + $k;
            $cout = 0.0;
            if ($pred !== null) {
                $cout += (float) ($d[$pred][$idxNouveau] ?? 0);
            }
            if ($succ !== null) {
                $cout += (float) ($d[$idxNouveau][$succ] ?? 0);
            }
            if ($pred !== null && $succ !== null) {
                $cout -= (float) ($d[$pred][$succ] ?? 0);
            }
            if ($cout < $meilleurCout) {
                $meilleurCout = $cout;
                $meilleur = $k;
            }
        }

        return $meilleur;
    }
}
