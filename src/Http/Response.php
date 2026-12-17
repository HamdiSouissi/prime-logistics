<?php
declare(strict_types=1);

namespace PrimeLogistics\Http;

use PrimeLogistics\Config;
use PrimeLogistics\Support\JournalLenteurs;
use PrimeLogistics\Support\Logger;
use PrimeLogistics\Support\RequestTiming;

/** Réponses JSON homogènes et en-têtes de sécurité applicables à toute requête. */
final class Response
{
    /** Pose les en-têtes de sécurité ; les domaines de tuiles viennent de la configuration. */
    public static function applySecurityHeaders(): void
    {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: same-origin');
        // Caméra (scan d'étiquette) et géolocalisation limitées à cette origine.
        header('Permissions-Policy: camera=(self), microphone=(), geolocation=(self)');
        header_remove('X-Powered-By');

        // Le service worker et les modules ES sont servis depuis la même origine.
        // Les tuiles sont des images : elles ne nécessitent pas connect-src.
        $imageSources = [
            "'self'",
            'data:',
            'blob:',
            'https://*.basemaps.cartocdn.com',
            'https://tile.openstreetmap.org',
        ];
        foreach (['map.tiles_url', 'map.fallback_url'] as $configKey) {
            $url = (string) Config::get($configKey, '');
            $host = parse_url($url, PHP_URL_HOST);
            if (!is_string($host) || $host === '') {
                continue;
            }
            // {s} est remplacé par a, b, c ou d par Leaflet.
            $host = str_replace('{s}.', '*.', $host);
            $imageSources[] = 'https://' . $host;
        }

        // Styles : aucune balise <style> ni feuille externe n'est acceptée (style-src 'self').
        // Seuls les attributs style="" restent permis (style-src-attr) : Leaflet et quelques gabarits
        // SVG en ont besoin, et un attribut de style ne peut pas exécuter de script.
        $policy = implode('; ', [
            "default-src 'self'",
            "base-uri 'self'",
            "object-src 'none'",
            "frame-ancestors 'none'",
            "form-action 'self'",
            "script-src 'self' 'wasm-unsafe-eval'",
            "worker-src 'self'",
            "style-src 'self'",
            "style-src-attr 'unsafe-inline'",
            "font-src 'self' data:",
            'img-src ' . implode(' ', array_unique($imageSources)),
            "connect-src 'self'",
            // Bips du scanner : sons générés en mémoire (blob:), sinon default-src les bloque.
            "media-src 'self' blob: data:",
        ]);
        header('Content-Security-Policy: ' . $policy);

        // Audit SEC-14 : HSTS aussi quand TLS s'arrête au proxy (X-Forwarded-Proto).
        if (Config::get('app.env') === 'prod' && Request::estHttps()) {
            header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
        }
    }

    /** Envoie une réponse JSON et termine la requête. */
    public static function json(array $payload, int $status = 200): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        if (RequestTiming::isStarted()) {
            $totalMs = RequestTiming::totalMs();
            header('Server-Timing: ' . RequestTiming::headerValue());
            JournalLenteurs::api(RequestTiming::action(), $status, $totalMs, RequestTiming::dbMs(), RequestTiming::queryCount());
            if ($totalMs > 300.0) {
                (new Logger(__DIR__ . '/../../storage/logs'))->log('warning', 'Requête API lente', [
                    'action' => RequestTiming::action(),
                    'status' => $status,
                    'total_ms' => $totalMs,
                    'db_ms' => RequestTiming::dbMs(),
                    'auth_ms' => RequestTiming::authMs(),
                    'queries' => RequestTiming::queryCount(),
                ]);
            }
        }
        echo json_encode(
            $payload,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE
        );
        exit;
    }

    /** Réponse de succès : {"ok": true, "data": ...}. */
    public static function success(mixed $data, int $status = 200): void
    {
        self::json(['ok' => true, 'data' => $data], $status);
    }

    /**
     * Réponse de succès avec ETag : si le client renvoie le même If-None-Match, 304 sans corps.
     * Le corps d'une réponse 200 reste exactement celui de success().
     */
    public static function successAvecEtag(mixed $data, string $etag): void
    {
        $valeur = '"' . $etag . '"';
        header('ETag: ' . $valeur);
        if (trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $valeur) {
            http_response_code(304);
            header('Cache-Control: no-store');
            if (RequestTiming::isStarted()) {
                header('Server-Timing: ' . RequestTiming::headerValue());
            }
            exit;
        }
        self::success($data);
    }

    /** Réponse d'erreur : {"ok": false, "error": {code, message, details?}}. */
    public static function error(
        string $code,
        string $message,
        int $status = 400,
        array $details = []
    ): void {
        $error = ['code' => $code, 'message' => $message];
        if ($details !== []) {
            $error['details'] = $details;
        }
        self::json(['ok' => false, 'error' => $error], $status);
    }
}
