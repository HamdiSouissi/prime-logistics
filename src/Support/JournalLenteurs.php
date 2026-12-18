<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/**
 * Journal des lenteurs (storage/logs/lent.log) : requêtes API de plus de 800 ms
 * et requêtes SQL de plus de 300 ms. Aucune donnée personnelle : action, durée,
 * SQL sans valeur de paramètre. Rotation à 1 Mo, 3 fichiers conservés.
 * Désactivable par la clé de configuration `perf.journal_lenteurs` (activé par défaut).
 */
final class JournalLenteurs
{
    public const SEUIL_API_MS = 800.0;
    public const SEUIL_SQL_MS = 300.0;
    private const TAILLE_MAX = 1_048_576;
    private const FICHIERS = 3;

    private static ?string $dossier = null;
    private static ?bool $actif = null;

    /** Pour les tests : dossier cible et activation forcés. */
    public static function configurer(?string $dossier, ?bool $actif = null): void
    {
        self::$dossier = $dossier;
        self::$actif = $actif;
    }

    private static function actif(): bool
    {
        if (self::$actif !== null) {
            return self::$actif;
        }
        try {
            return (bool) \PrimeLogistics\Config::get('perf.journal_lenteurs', true);
        } catch (\Throwable) {
            return true;
        }
    }

    public static function api(string $action, int $status, float $totalMs, float $dbMs, int $requetes): void
    {
        if ($totalMs <= self::SEUIL_API_MS) {
            return;
        }
        self::ecrire('API', [
            'action' => $action,
            'status' => $status,
            'total_ms' => round($totalMs, 1),
            'db_ms' => round($dbMs, 1),
            'requetes' => $requetes,
        ]);
    }

    public static function sql(string $sql, float $ms): void
    {
        if ($ms <= self::SEUIL_SQL_MS) {
            return;
        }
        $action = RequestTiming::isStarted() ? RequestTiming::action() : '';
        self::ecrire('SQL', [
            'action' => $action,
            'ms' => round($ms, 1),
            'sql' => self::nettoyerSql($sql),
        ]);
    }

    /** Retire les littéraux (chaînes, nombres) et espaces superflus : jamais de valeur dans le journal. */
    public static function nettoyerSql(string $sql): string
    {
        $sql = preg_replace("/'(?:[^'\\\\]|\\\\.|'')*'|\"(?:[^\"\\\\]|\\\\.)*\"/s", '?', $sql) ?? $sql;
        $sql = preg_replace('/\b\d+(?:\.\d+)?\b/', '?', $sql) ?? $sql;
        $sql = preg_replace('/\s+/', ' ', trim($sql)) ?? $sql;

        return mb_substr($sql, 0, 600);
    }

    /** @param array<string, mixed> $champs */
    private static function ecrire(string $type, array $champs): void
    {
        if (!self::actif()) {
            return;
        }
        $dossier = self::$dossier ?? __DIR__ . '/../../storage/logs';
        if (!is_dir($dossier) && !@mkdir($dossier, 0775, true) && !is_dir($dossier)) {
            return;
        }
        $fichier = $dossier . DIRECTORY_SEPARATOR . 'lent.log';
        self::tourner($fichier);
        $ligne = sprintf(
            '[%s] %s %s',
            date('Y-m-d H:i:s'),
            $type,
            json_encode($champs, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE)
        );
        @file_put_contents($fichier, $ligne . PHP_EOL, FILE_APPEND | LOCK_EX);
    }

    /** lent.log → lent.log.1 → lent.log.2 (le plus ancien est supprimé). */
    private static function tourner(string $fichier): void
    {
        clearstatcache(true, $fichier);
        if (!is_file($fichier) || (int) @filesize($fichier) < self::TAILLE_MAX) {
            return;
        }
        $dernier = $fichier . '.' . (self::FICHIERS - 1);
        if (is_file($dernier)) {
            @unlink($dernier);
        }
        for ($i = self::FICHIERS - 2; $i >= 1; $i--) {
            if (is_file($fichier . '.' . $i)) {
                @rename($fichier . '.' . $i, $fichier . '.' . ($i + 1));
            }
        }
        @rename($fichier, $fichier . '.1');
    }
}
