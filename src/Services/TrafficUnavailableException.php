<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use RuntimeException;

/** Indique pourquoi le trafic en direct est abandonné au profit du repli OSRM. */
final class TrafficUnavailableException extends RuntimeException
{
    public const DISABLED = 'disabled';
    public const QUOTA = 'quota';
    public const ERROR = 'error';

    public function __construct(private readonly string $reason)
    {
        parent::__construct('Trafic en direct indisponible (' . $reason . ').');
    }

    public function reason(): string
    {
        return $this->reason;
    }
}
