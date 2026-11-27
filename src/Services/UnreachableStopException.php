<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use RuntimeException;

/** Point de livraison inaccessible en voiture dans la matrice OSRM. */
final class UnreachableStopException extends RuntimeException
{
    public function __construct(
        private readonly int $stopIndex,
        private readonly string $stopLabel
    ) {
        parent::__construct(sprintf(
            'Adresse injoignable en voiture : « %s » (arrêt %d). Vérifiez le point sur la carte.',
            $stopLabel,
            $stopIndex + 1
        ));
    }

    /** Index de l'arrêt dans la liste envoyée par le client. */
    public function stopIndex(): int
    {
        return $this->stopIndex;
    }

    /** Libellé de l'adresse concernée. */
    public function stopLabel(): string
    {
        return $this->stopLabel;
    }
}
