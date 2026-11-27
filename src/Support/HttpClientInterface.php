<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Contrôle minimal des appels HTTP sortants, pour rendre les services testables. */
interface HttpClientInterface
{
    /** @param array<string, string> $headers @return array{status: int, body: string, headers: array<string, string>} */
    public function get(string $url, array $headers = [], int $timeout = 10): array;

    /** @param array<string, string> $headers @return array{status: int, body: string, headers: array<string, string>} */
    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array;
}
