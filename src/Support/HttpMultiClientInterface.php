<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Transport parallèle pour interroger plusieurs fournisseurs en une seule passe. */
interface HttpMultiClientInterface
{
    /**
     * @param array<string, array{url: string, headers: list<string>, timeout: int}> $requests
     * @return array<string, array{status: int, body: string}>
     */
    public function getMany(array $requests): array;
}
