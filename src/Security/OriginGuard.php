<?php
declare(strict_types=1);

namespace PrimeLogistics\Security;

use PrimeLogistics\Http\Request;

/** Refuse les appels API qui ne viennent pas d'une origine autorisée. */
final class OriginGuard
{
    /**
     * @param list<string> $allowedOrigins
     * @param bool $allowTestTunnels Réservé au dev : origines `*.trycloudflare.com` en HTTPS.
     */
    public function __construct(
        private readonly array $allowedOrigins,
        private readonly bool $allowTestTunnels = false
    ) {
    }

    /** Vérifie le type de contenu, l'en-tête applicatif et l'origine. */
    public function passes(Request $request): bool
    {
        $contentType = strtolower((string) $request->header('Content-Type'));
        if (!str_starts_with($contentType, 'application/json')) {
            return false;
        }

        if ($request->header('X-Requested-With') !== 'PrimeLogistics') {
            return false;
        }

        $rawOrigin = $request->header('Origin') ?? $request->header('Referer');
        if ($rawOrigin === null || $rawOrigin === '') {
            return false;
        }

        $origin = $this->normalize($rawOrigin);
        if ($origin === '') {
            return false;
        }

        foreach ($this->allowedOrigins as $allowed) {
            if ($origin === $this->normalize((string) $allowed)) {
                return true;
            }
        }

        if ($this->allowTestTunnels
            && preg_match('/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i', $origin) === 1
        ) {
            return true;
        }

        return false;
    }

    /** Ramène une URL ou une origine à son couple scheme://hôte:port. */
    private function normalize(string $value): string
    {
        $parts = parse_url(trim($value));
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) {
            return '';
        }

        $port = isset($parts['port']) ? ':' . $parts['port'] : '';

        return strtolower($parts['scheme'] . '://' . $parts['host'] . $port);
    }
}
