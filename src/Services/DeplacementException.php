<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** V1.6 — Refus métier d'un déplacement de point (code d'erreur API + statut HTTP). */
final class DeplacementException extends \RuntimeException
{
    public function __construct(public readonly string $codeApi, string $message, public readonly int $http = 409)
    {
        parent::__construct($message);
    }
}
