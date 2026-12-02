<?php
declare(strict_types=1);

namespace PrimeLogistics\Http;

/** Accès normalisé à la requête entrante, sans suppléance de session. */
final class Request
{
    public function method(): string
    {
        return strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    }

    public function query(string $key, mixed $default = null): mixed
    {
        return $_GET[$key] ?? $default;
    }

    /** Lit un cookie sous forme de chaîne, sinon null. */
    public function cookie(string $name): ?string
    {
        $value = $_COOKIE[$name] ?? null;

        return is_string($value) && $value !== '' ? $value : null;
    }

    /** Lit un en-tête quelle que soit la façon dont PHP l'expose. */
    public function header(string $name): ?string
    {
        $normalized = strtoupper(str_replace('-', '_', $name));

        if (function_exists('getallheaders')) {
            foreach (getallheaders() as $key => $value) {
                if (strtoupper(str_replace('-', '_', (string) $key)) === $normalized) {
                    return (string) $value;
                }
            }
        }

        $serverKey = in_array($normalized, ['CONTENT_TYPE', 'CONTENT_LENGTH'], true)
            ? $normalized
            : 'HTTP_' . $normalized;
        $value = $_SERVER[$serverKey] ?? null;

        return is_string($value) ? $value : null;
    }

    /**
     * IP du client. Derrière le proxy local (tunnel Cloudflare), toutes les requêtes
     * arrivent de 127.0.0.1 : on utilise alors CF-Connecting-IP, jamais ailleurs.
     */
    public function ip(): string
    {
        $remote = trim((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
        if ($remote !== '127.0.0.1' && $remote !== '::1') {
            return $remote;
        }

        $forwarded = $this->header('CF-Connecting-IP');
        $forwarded = is_string($forwarded) ? trim($forwarded) : '';

        return filter_var($forwarded, FILTER_VALIDATE_IP) !== false ? $forwarded : $remote;
    }

    /** Décode le corps JSON ; un corps invalide est traité comme vide puis validé en aval. */
    public function json(): array
    {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }

        $decoded = json_decode($raw, true);

        return is_array($decoded) ? $decoded : [];
    }
}
