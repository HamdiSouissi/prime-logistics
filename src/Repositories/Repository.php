<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Base des dépôts : chaque dépôt reçoit l'identifiant d'entreprise de la session
 * et l'impose dans chaque requête (isolation garantie côté code, jamais déduite
 * d'une entrée du client). Chaque requête doit contenir explicitement
 * `entreprise_id = ?` et passer l'identifiant en premier paramètre.
 */
abstract class Repository
{
    public function __construct(
        protected readonly \PDO $pdo,
        protected readonly string $entrepriseId
    ) {
    }

    /** Identifiant d'entreprise de la session, à passer en premier paramètre. */
    protected function entreprise(): string
    {
        return $this->entrepriseId;
    }

    protected function run(string $sql, array $params = []): \PDOStatement
    {
        $statement = $this->pdo->prepare($sql);
        $statement->execute($params);

        return $statement;
    }

    protected function fetchOne(string $sql, array $params = []): ?array
    {
        $row = $this->run($sql, $params)->fetch(\PDO::FETCH_ASSOC);

        return $row === false ? null : $row;
    }

    protected function fetchAll(string $sql, array $params = []): array
    {
        return $this->run($sql, $params)->fetchAll(\PDO::FETCH_ASSOC);
    }

    /** UUID v4 servi par le serveur quand le téléphone n'en fournit pas. */
    public static function uuid(): string
    {
        $data = random_bytes(16);
        $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
        $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);

        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }
}
