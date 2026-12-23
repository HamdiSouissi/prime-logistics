<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/**
 * Connexion PDO unique vers MySQL. Requêtes préparées uniquement.
 * Absence du bloc `db` dans la configuration = mode sans compte (fonctionnement V1.1).
 */
final class Database
{
    private static ?\PDO $pdo = null;

    /** @param array<string, mixed> $config Configuration complète de l'application. */
    public static function available(array $config): bool
    {
        return isset($config['db']['name']);
    }

    /** @param array<string, mixed> $config Configuration complète de l'application. */
    public static function get(array $config): \PDO
    {
        if (self::$pdo instanceof \PDO) {
            return self::$pdo;
        }
        if (!self::available($config)) {
            throw new \RuntimeException('Base de données non configurée (bloc `db` absent).');
        }
        $db = $config['db'];
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            (string) ($db['host'] ?? '127.0.0.1'),
            (int) ($db['port'] ?? 3306),
            (string) $db['name']
        );
        self::$pdo = new TimedPdo($dsn, (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''), [
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_EMULATE_PREPARES => false,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
            \PDO::ATTR_STATEMENT_CLASS => [TimedPdoStatement::class],
            // Même fuseau que PHP : NOW() et les horodatages MySQL restent cohérents avec date().
            // MariaDB 11.6+ refuse par défaut (erreur 1020) une ligne modifiée par une transaction concurrente
            // au lieu d'attendre le verrou : on garde le comportement habituel. MySQL et les anciennes
            // versions de MariaDB lisent la partie /*M!…*/ comme un commentaire.
            \PDO::MYSQL_ATTR_INIT_COMMAND => "SET time_zone = '" . (new \DateTimeImmutable())->format('P') . "'"
                . ' /*M!110402 , innodb_snapshot_isolation = OFF */',
        ]);

        return self::$pdo;
    }

    /** Permet aux tests de recâbler une connexion dédiée (base de test). */
    public static function set(\PDO $pdo): void
    {
        self::$pdo = $pdo;
    }
}
