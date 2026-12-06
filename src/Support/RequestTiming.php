<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/**
 * Mesure légère des temps d'exécution d'une requête API (Server-Timing) :
 * temps total, temps base de données cumulé et temps d'authentification.
 */
final class RequestTiming
{
    private static bool $started = false;
    private static int $startNs = 0;
    private static int $dbNs = 0;
    private static int $authNs = 0;
    private static ?int $authStartNs = null;
    private static int $queries = 0;
    private static string $action = '';

    public static function start(): void
    {
        self::$started = true;
        self::$startNs = hrtime(true);
        self::$dbNs = 0;
        self::$authNs = 0;
        self::$authStartNs = null;
        self::$queries = 0;
        self::$action = '';
    }

    public static function reset(): void
    {
        self::$started = false;
        self::$startNs = 0;
        self::$dbNs = 0;
        self::$authNs = 0;
        self::$authStartNs = null;
        self::$queries = 0;
        self::$action = '';
    }

    public static function isStarted(): bool
    {
        return self::$started;
    }

    public static function setAction(string $action): void
    {
        self::$action = $action;
    }

    public static function action(): string
    {
        return self::$action;
    }

    public static function startAuth(): void
    {
        self::$authStartNs = hrtime(true);
    }

    public static function stopAuth(): void
    {
        if (self::$authStartNs !== null) {
            self::$authNs += max(0, hrtime(true) - self::$authStartNs);
            self::$authStartNs = null;
        }
    }

    public static function addDbNs(int $ns): void
    {
        if (!self::$started) {
            return;
        }
        self::$dbNs += max(0, $ns);
        self::$queries++;
    }

    public static function totalMs(): float
    {
        if (!self::$started) {
            return 0.0;
        }

        return round((hrtime(true) - self::$startNs) / 1_000_000, 2);
    }

    public static function dbMs(): float
    {
        return round(self::$dbNs / 1_000_000, 2);
    }

    public static function authMs(): float
    {
        return round(self::$authNs / 1_000_000, 2);
    }

    public static function queryCount(): int
    {
        return self::$queries;
    }

    public static function headerValue(): string
    {
        return sprintf(
            'total;dur=%.2f, db;dur=%.2f, auth;dur=%.2f',
            self::totalMs(),
            self::dbMs(),
            self::authMs()
        );
    }
}
