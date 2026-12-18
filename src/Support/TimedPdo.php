<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/**
 * Sous-classe PDO mesurant le temps cumulé passé dans les requêtes SQL.
 */
final class TimedPdo extends \PDO
{
    public function exec(string $statement): int|false
    {
        $t0 = hrtime(true);
        try {
            return parent::exec($statement);
        } finally {
            $ns = hrtime(true) - $t0;
            RequestTiming::addDbNs($ns);
            JournalLenteurs::sql($statement, $ns / 1_000_000);
        }
    }

    public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): \PDOStatement|false
    {
        $t0 = hrtime(true);
        try {
            if ($fetchMode === null) {
                return parent::query($query);
            }

            return parent::query($query, $fetchMode, ...$fetchModeArgs);
        } finally {
            $ns = hrtime(true) - $t0;
            RequestTiming::addDbNs($ns);
            JournalLenteurs::sql($query, $ns / 1_000_000);
        }
    }
}

/**
 * Statement PDO instrumenté pour chronométrer chaque execute().
 */
final class TimedPdoStatement extends \PDOStatement
{
    protected function __construct()
    {
    }

    public function execute(?array $params = null): bool
    {
        $t0 = hrtime(true);
        try {
            return parent::execute($params);
        } finally {
            $ns = hrtime(true) - $t0;
            RequestTiming::addDbNs($ns);
            JournalLenteurs::sql($this->queryString, $ns / 1_000_000);
        }
    }
}
