<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

/** Outils communs aux services de statistiques : requêtes préparées, arrondis, formats. */
abstract class Base
{
    public function __construct(protected readonly \PDO $pdo)
    {
    }

    /**
     * @param list<mixed> $params
     * @return list<array<string, mixed>>
     */
    protected function lignes(string $sql, array $params): array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);

        return $stmt->fetchAll(\PDO::FETCH_ASSOC);
    }

    /** @param list<mixed> $params */
    protected function ligne(string $sql, array $params): array
    {
        return $this->lignes($sql, $params)[0] ?? [];
    }

    /**
     * Perf : lignes de préparation rattachées à leur tournée, en deux branches disjointes réunies par UNION ALL
     * (tournée directe, ou affectation quand la préparation n'a pas encore de tournée). Remplace une jointure
     * avec OR qui empêchait l'usage des index ; le résultat est strictement le même.
     *
     * @param list<mixed> $p paramètres de $w
     * @return array{0: string, 1: list<mixed>} table dérivée « u » et ses paramètres (ceux de $w, deux fois)
     */
    protected function preparationsParTournee(string $colonnes, string $w, array $p): array
    {
        $de = 'FROM preparation_lignes pl JOIN preparations pr ON pr.id = pl.preparation_id
            JOIN tournees t ON t.entreprise_id = pr.entreprise_id AND ';
        $sql = "(SELECT $colonnes $de t.id = pr.tournee_id WHERE $w
            UNION ALL
            SELECT $colonnes $de t.affectation_id = pr.affectation_id WHERE pr.tournee_id IS NULL AND $w) u";

        return [$sql, [...$p, ...$p]];
    }

    protected function pct(int|float|string|null $partie, int|float|string|null $total, int $decimales = 1): ?float
    {
        $total = (float) $total;

        return $total > 0 ? round(100 * (float) $partie / $total, $decimales) : null;
    }

    protected function moy(array $valeurs, int $decimales = 1): ?float
    {
        $valeurs = array_values(array_filter($valeurs, static fn ($v): bool => $v !== null));

        return $valeurs === [] ? null : round(array_sum($valeurs) / count($valeurs), $decimales);
    }

    /** Secondes → minutes entières, null conservé. */
    protected function minutes(int|float|string|null $secondes): ?int
    {
        return $secondes === null || $secondes === '' ? null : (int) round((float) $secondes / 60);
    }

    /** Secondes depuis minuit → « HH:MM » (24 h). */
    protected function heure(int|float|string|null $secondes): ?string
    {
        if ($secondes === null || $secondes === '') {
            return null;
        }
        $s = (int) round((float) $secondes);

        return sprintf('%02d:%02d', intdiv($s, 3600) % 24, intdiv($s % 3600, 60));
    }

    /**
     * Évolution entre deux valeurs.
     *
     * @return array{valeur: float|null, delta: float|null, unite: string, mieux: int}
     */
    protected function evolution(?float $courant, ?float $precedent, string $unite, int $mieux): array
    {
        $delta = null;
        if ($courant !== null && $precedent !== null) {
            $delta = $unite === '%' && $precedent != 0.0
                ? round(100 * ($courant - $precedent) / $precedent, 1)
                : ($unite === '%' ? null : round($courant - $precedent, 1));
        }

        return ['valeur' => $courant, 'delta' => $delta, 'unite' => $unite, 'mieux' => $mieux];
    }
}
