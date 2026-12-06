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

    /**
     * Audit ARC-01 : exécute $travail dans une transaction PDO (commit, ou
     * rollBack puis relance de l'erreur). Réentrant : si une transaction est
     * déjà ouverte par l'appelant, $travail s'y exécute sans en ouvrir d'autre.
     *
     * @template T
     * @param callable(): T $travail
     * @return T
     */
    public static function enTransaction(\PDO $pdo, callable $travail): mixed
    {
        if ($pdo->inTransaction()) {
            return $travail();
        }
        $pdo->beginTransaction();
        try {
            $resultat = $travail();
            $pdo->commit();

            return $resultat;
        } catch (\Throwable $erreur) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $erreur;
        }
    }

    /**
     * Audit SEC-13 : un UUID fourni par le client est-il déjà pris (n'importe
     * quelle entreprise) ? Sert à en attribuer un neuf sans révéler l'existence.
     */
    public static function uuidPris(\PDO $pdo, string $table, string $id): bool
    {
        if (!in_array($table, ['lieux', 'tournees_types', 'tournees', 'arrets', 'pauses', 'affectations'], true)) {
            throw new \InvalidArgumentException('Table inconnue.');
        }
        $statement = $pdo->prepare('SELECT 1 FROM ' . $table . ' WHERE id = ? LIMIT 1');
        $statement->execute([$id]);

        return $statement->fetchColumn() !== false;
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
