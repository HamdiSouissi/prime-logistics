<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

/** V1.6 — Refus métier de la lettre de voiture (code API, statut HTTP, détails éventuels). */
final class LettreVoitureException extends \RuntimeException
{
    /** @param array<string, mixed> $details */
    public function __construct(public readonly string $codeApi, string $message, public readonly int $http = 422, public readonly array $details = [])
    {
        parent::__construct($message);
    }
}
