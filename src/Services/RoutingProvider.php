<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use RuntimeException;
use PrimeLogistics\Services\UnreachableStopException;

/** Contrat minimal attendu d'un fournisseur de routage pour la planification. */
interface RoutingProvider
{
    /**
     * Matrice des coûts entre tous les points, indice 0 étant le dépôt.
     *
     * @param list<array{lat: float, lng: float}> $points
     * @return array{durations: list<list<float|null>>, distances: list<list<float|null>>}
     * @throws RuntimeException
     * @throws UnreachableStopException
     */
    public function matrix(array $points): array;

    /**
     * Itinéraire passant par les points dans l'ordre fourni.
     *
     * @param list<array{lat: float, lng: float}> $points
     * @return array{distance: float, duration: float, geometry: list<array{0: float, 1: float}>}
     * @throws RuntimeException
     */
    public function route(array $points): array;
}
