<?php
declare(strict_types=1);

namespace PrimeLogistics\Http;

use PrimeLogistics\Config;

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

    /** La requête arrive-t-elle d'un proxy local (tunnel Cloudflare, reverse proxy sur la machine) ? */
    public static function depuisProxyLocal(): bool
    {
        $remote = trim((string) ($_SERVER['REMOTE_ADDR'] ?? ''));

        return $remote === '127.0.0.1' || $remote === '::1';
    }

    /**
     * Audit SEC-03 / SEC-14 : le visiteur est-il en HTTPS ? Vrai si Apache voit
     * HTTPS, ou si un proxy de confiance (local, ou `app.trust_proxy_headers`)
     * annonce HTTPS via X-Forwarded-Proto ou CF-Visitor (TLS terminé au proxy).
     */
    public static function estHttps(): bool
    {
        if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
            return true;
        }
        if (!self::depuisProxyLocal() && !(bool) Config::get('app.trust_proxy_headers', false)) {
            return false;
        }
        $proto = strtolower(trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))[0]));
        $visitor = (string) ($_SERVER['HTTP_CF_VISITOR'] ?? '');

        return $proto === 'https' || str_contains($visitor, '"https"');
    }

    /**
     * IP du client.
     * - Si `app.trust_proxy_headers = true` (reverse proxy IONOS/Cloudflare), lit
     *   la dernière IP de `X-Forwarded-For` (ajoutée par le proxy de confiance,
     *   non falsifiable par le client) ; si invalide, retombe sur `REMOTE_ADDR`.
     * - Derrière un proxy local (tunnel Cloudflare, 127.0.0.1 / ::1), lit
     *   `CF-Connecting-IP` si `app.trust_cf_header` est actif (audit SEC-10).
     * - Sinon, retourne `REMOTE_ADDR`.
     */
    public function ip(): string
    {
        $remote = trim((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'));

        if ((bool) Config::get('app.trust_proxy_headers', false)) {
            $xff = $this->header('X-Forwarded-For');
            if (is_string($xff) && $xff !== '') {
                $parts = explode(',', $xff);
                $last = trim((string) end($parts));
                return filter_var($last, FILTER_VALIDATE_IP) !== false ? $last : $remote;
            }
        }

        if ($remote !== '127.0.0.1' && $remote !== '::1') {
            return $remote;
        }
        $confiance = Config::get('app.trust_cf_header');
        if ($confiance === null) {
            $confiance = Config::get('app.env', 'dev') !== 'prod';
        }
        if (!(bool) $confiance) {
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
