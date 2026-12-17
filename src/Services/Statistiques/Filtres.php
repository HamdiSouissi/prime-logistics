<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

/**
 * Filtres communs aux statistiques (V1.5) : entreprise, période (et la période précédente de même
 * durée), tournée type et chauffeur facultatifs. Toutes les requêtes passent par where() : aucune valeur
 * n'est concaténée dans le SQL.
 */
final class Filtres
{
    /** Périodes proposées → nombre de jours. */
    public const PERIODES = ['7j' => 7, '30j' => 30, '3m' => 90, 'annee' => 365];
    /** Une arrivée est « à l'heure » jusqu'à cette tolérance (minutes). */
    public const TOLERANCE_MIN = 5;
    /** Objectif de ponctualité (%) : pas de réglage en base, constante serveur. */
    public const OBJECTIF_PONCTUALITE = 95;
    /** Durée de chargement prévue au dépôt (minutes) : pas de réglage en base, constante serveur. */
    public const CHARGEMENT_PREVU_MIN = 30;
    /** Durée de journée au-delà de laquelle une tournée « dépasse » (minutes). */
    public const JOURNEE_MAX_MIN = 480;

    public function __construct(
        public readonly string $entrepriseId,
        public readonly string $periode,
        public readonly \DateTimeImmutable $debut,
        public readonly \DateTimeImmutable $fin,
        public readonly \DateTimeImmutable $debutPrecedent,
        public readonly \DateTimeImmutable $finPrecedent,
        public readonly ?string $tourneeTypeId,
        public readonly ?string $chauffeurId,
    ) {
    }

    /** @param array<string, mixed> $payload */
    public static function depuis(string $entrepriseId, array $payload): self
    {
        $cle = is_string($payload['periode'] ?? null) && isset(self::PERIODES[$payload['periode']]) ? (string) $payload['periode'] : '30j';
        $jours = self::PERIODES[$cle];
        $fin = new \DateTimeImmutable('today');
        $debut = $fin->modify('-' . ($jours - 1) . ' days');
        $id = static function (mixed $v): ?string {
            $v = is_string($v) ? trim($v) : '';

            return $v !== '' && strlen($v) <= 64 ? $v : null;
        };

        return new self(
            $entrepriseId,
            $cle,
            $debut,
            $fin,
            $debut->modify('-' . $jours . ' days'),
            $debut->modify('-1 day'),
            $id($payload['tournee_id'] ?? null),
            $id($payload['chauffeur_id'] ?? null),
        );
    }

    public function jours(): int
    {
        return self::PERIODES[$this->periode];
    }

    /**
     * Clause WHERE sur la tournée (alias `t`) : entreprise, terminée, dates, filtres facultatifs.
     *
     * @return array{0: string, 1: list<string>}
     */
    public function where(bool $precedent = false, string $t = 't'): array
    {
        $debut = $precedent ? $this->debutPrecedent : $this->debut;
        $fin = $precedent ? $this->finPrecedent : $this->fin;
        $sql = "$t.entreprise_id = ? AND $t.statut = 'terminee' AND $t.date BETWEEN ? AND ?";
        $params = [$this->entrepriseId, $debut->format('Y-m-d'), $fin->format('Y-m-d')];
        if ($this->tourneeTypeId !== null) {
            $sql .= " AND $t.tournee_type_id = ?";
            $params[] = $this->tourneeTypeId;
        }
        if ($this->chauffeurId !== null) {
            $sql .= " AND $t.chauffeur_id = ?";
            $params[] = $this->chauffeurId;
        }

        return [$sql, $params];
    }

    /** Clé stable (cache des recommandations) : entreprise, période, filtres. */
    public function cle(): string
    {
        return $this->periode . '|' . ($this->tourneeTypeId ?? '') . '|' . ($this->chauffeurId ?? '');
    }
}
