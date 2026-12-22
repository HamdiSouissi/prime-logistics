<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Forfaits;

/** Limite du forfait atteinte : traduite en 403 FORFAIT_LIMITE par public/api/index.php. */
final class LimiteDepassee extends \DomainException
{
    public function __construct(
        public readonly string $limite,
        public readonly int $maximum,
        public readonly int $actuel,
        string $message
    ) {
        parent::__construct($message);
    }
}
