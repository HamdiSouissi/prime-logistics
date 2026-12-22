<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Client HTTP qui sait aussi supprimer (API Stripe) ; remplaçable par un faux dans les tests. */
interface HttpClientRest extends HttpClientInterface
{
    /** @param array<string, string> $headers @return array{status: int, body: string, headers: array<string, string>} */
    public function supprimer(string $url, array $headers = [], int $timeout = 10): array;
}
