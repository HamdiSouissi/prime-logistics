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

        return $this->originAutorisee($rawOrigin);
    }

    /** Vérifie une requête d'image (tuiles proxy, médias) sans exiger Content-Type JSON ni X-Requested-With. */
    public function passesImage(Request $request): bool
    {
        $secFetchSite = strtolower((string) $request->header('Sec-Fetch-Site'));
        if ($secFetchSite !== '' && $secFetchSite !== 'same-origin' && $secFetchSite !== 'none') {
            return false;
        }

        $rawOrigin = $request->header('Origin') ?? $request->header('Referer');
        if ($rawOrigin !== null && $rawOrigin !== '') {
            return $this->originAutorisee($rawOrigin);
        }

        return $secFetchSite === 'same-origin';
    }

    /** Vérifie un envoi multipart/form-data (photos, signatures, imports Excel/CSV). */
    public function passesMultipart(Request $request): bool
    {
        $contentType = strtolower((string) $request->header('Content-Type'));
        if (!str_starts_with($contentType, 'multipart/form-data')) {
            return false;
        }

        if ($request->header('X-Requested-With') !== 'PrimeLogistics') {
            return false;
        }

        $rawOrigin = $request->header('Origin') ?? $request->header('Referer');
        if ($rawOrigin === null || $rawOrigin === '') {
            return false;
        }

        return $this->originAutorisee($rawOrigin);
    }

    private function originAutorisee(string $rawOrigin): bool
    {
        $origin = $this->normalize($rawOrigin);
        if ($origin === '') {
            return false;
        }

        if ($this->isSameHost($origin)) {
            return true;
        }

        foreach ($this->allowedOrigins as $allowed) {
            if ($origin === $this->normalize((string) $allowed)) {
                return true;
            }
        }

        return $this->allowTestTunnels
            && preg_match('/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i', $origin) === 1;
    }

    /** Vrai si l'origine appelante a le même hôte (et port) que la requête reçue. */
    private function isSameHost(string $origin): bool
    {
        $host = strtolower(trim((string) ($_SERVER['HTTP_HOST'] ?? '')));
        if ($host === '' || preg_match('/^[a-z0-9.-]+(?::\d+)?$/', $host) !== 1) {
            return false;
        }
        $parts = parse_url($origin);
        if (!is_array($parts) || !isset($parts['host'])) {
            return false;
        }
        $originHost = strtolower($parts['host']) . (isset($parts['port']) ? ':' . $parts['port'] : '');
        if ($originHost !== $host) {
            return false;
        }
        // Audit SEC-14 : même hôte mais schéma différent (http:// vers un site HTTPS) refusé.
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));

        return $scheme === (\PrimeLogistics\Http\Request::estHttps() ? 'https' : 'http');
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
