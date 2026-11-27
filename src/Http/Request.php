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

    public function ip(): string
    {
        return (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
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
