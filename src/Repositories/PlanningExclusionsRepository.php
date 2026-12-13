<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Exclusions ponctuelles (date) ou hebdomadaires (jour_semaine 1..7) des
 * tournées types non affectées sur le planning.
 */
final class PlanningExclusionsRepository extends Repository
{
    public function ajouter(
        string $tourneeTypeId,
        ?string $date,
        ?int $jourSemaine,
        ?string $creePar = null
    ): string {
        $this->validerCible($date, $jourSemaine);

        if ($date !== null) {
            $existante = $this->fetchOne(
                'SELECT id FROM planning_exclusions WHERE entreprise_id = ? AND tournee_type_id = ? AND date = ? LIMIT 1',
                [$this->entreprise(), $tourneeTypeId, $date]
            );
        } else {
            $existante = $this->fetchOne(
                'SELECT id FROM planning_exclusions WHERE entreprise_id = ? AND tournee_type_id = ? AND jour_semaine = ? LIMIT 1',
                [$this->entreprise(), $tourneeTypeId, $jourSemaine]
            );
        }

        if ($existante !== null) {
            return (string) $existante['id'];
        }

        $id = self::uuid();
        $this->run(
            'INSERT INTO planning_exclusions (id, entreprise_id, tournee_type_id, date, jour_semaine, cree_par)
             VALUES (?, ?, ?, ?, ?, ?)',
            [$id, $this->entreprise(), $tourneeTypeId, $date, $jourSemaine, $creePar]
        );

        return $id;
    }

    public function retirer(string $tourneeTypeId, ?string $date, ?int $jourSemaine): int
    {
        $this->validerCible($date, $jourSemaine);

        if ($date !== null) {
            $stmt = $this->run(
                'DELETE FROM planning_exclusions WHERE entreprise_id = ? AND tournee_type_id = ? AND date = ?',
                [$this->entreprise(), $tourneeTypeId, $date]
            );
        } else {
            $stmt = $this->run(
                'DELETE FROM planning_exclusions WHERE entreprise_id = ? AND tournee_type_id = ? AND jour_semaine = ?',
                [$this->entreprise(), $tourneeTypeId, $jourSemaine]
            );
        }

        return $stmt->rowCount();
    }

    /**
     * Retourne toutes les exclusions applicables sur la semaine commençant à $lundi
     * (exclusions ponctuelles de la semaine + règles hebdomadaires).
     *
     * @return list<array{id: string, tournee_type_id: string, date: ?string, jour_semaine: int|string|null}>
     */
    public function pourSemaine(string $lundi): array
    {
        $dimanche = (new \DateTimeImmutable($lundi))->modify('+6 days')->format('Y-m-d');

        return $this->fetchAll(
            'SELECT id, tournee_type_id, date, jour_semaine
             FROM planning_exclusions
             WHERE entreprise_id = ?
               AND ((date IS NOT NULL AND date BETWEEN ? AND ?) OR jour_semaine IS NOT NULL)',
            [$this->entreprise(), $lundi, $dimanche]
        );
    }

    private function validerCible(?string $date, ?int $jourSemaine): void
    {
        $aDate = $date !== null;
        $aJour = $jourSemaine !== null;
        if ($aDate === $aJour) {
            throw new \InvalidArgumentException('Exactement un des deux champs date ou jour_semaine doit être renseigné.');
        }
        if ($aJour && ($jourSemaine < 1 || $jourSemaine > 7)) {
            throw new \InvalidArgumentException('jour_semaine doit être compris entre 1 et 7.');
        }
    }
}
