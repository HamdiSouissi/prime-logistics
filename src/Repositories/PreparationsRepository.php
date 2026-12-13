<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Dépôt des préparations de points (BL et cagettes) — V1.4.
 */
final class PreparationsRepository extends Repository
{
    public function trouverPourAffectationLieuDate(string $affectationId, string $lieuId, string $date): ?array
    {
        return $this->fetchOne(
            'SELECT p.*, u.nom AS prepare_par_nom
             FROM preparations p
             LEFT JOIN utilisateurs u ON u.id = p.prepare_par AND u.entreprise_id = p.entreprise_id
             WHERE p.entreprise_id = ? AND p.date = ? AND p.affectation_id = ? AND p.lieu_id = ?',
            [$this->entreprise(), $date, $affectationId, $lieuId]
        );
    }

    /** @return list<array<string, mixed>> */
    public function lignesDe(string $preparationId): array
    {
        return $this->fetchAll(
            'SELECT id, produit_id, code_barres, libelle, quantite, position
             FROM preparation_lignes
             WHERE preparation_id = ?
             ORDER BY position ASC',
            [$preparationId]
        );
    }

    public function derniereAvantDate(string $lieuId, string $date): ?array
    {
        return $this->fetchOne(
            "SELECT p.id, p.date, p.cagettes, p.prepare_le
             FROM preparations p
             WHERE p.entreprise_id = ? AND p.lieu_id = ? AND p.date < ? AND p.statut = 'prepare'
             ORDER BY p.date DESC, p.prepare_le DESC
             LIMIT 1",
            [$this->entreprise(), $lieuId, $date]
        );
    }

    /**
     * Préparations validées pour une liste d'affectations.
     *
     * @param list<string> $affectationIds
     * @return array<string, array{statut: string, prepare_par: ?string, prepare_le: ?string, cagettes: ?int}>
     */
    public function parAffectations(array $affectationIds): array
    {
        $ids = array_values(array_unique(array_filter($affectationIds, static fn (string $v): bool => $v !== '')));
        if ($ids === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($ids), '?'));
        $rows = $this->fetchAll(
            "SELECT p.affectation_id, p.lieu_id, p.statut, p.cagettes, p.prepare_le, u.nom AS prepare_par_nom
             FROM preparations p
             LEFT JOIN utilisateurs u ON u.id = p.prepare_par AND u.entreprise_id = p.entreprise_id
             WHERE p.entreprise_id = ? AND p.statut = 'prepare' AND p.affectation_id IN ($marques)",
            [$this->entreprise(), ...$ids]
        );
        $map = [];
        foreach ($rows as $row) {
            $cle = (string) $row['affectation_id'] . '|' . (string) $row['lieu_id'];
            $map[$cle] = [
                'statut' => (string) $row['statut'],
                'prepare_par' => $row['prepare_par_nom'] !== null ? (string) $row['prepare_par_nom'] : null,
                'prepare_le' => $row['prepare_le'] !== null ? (string) $row['prepare_le'] : null,
                'cagettes' => $row['cagettes'] !== null ? (int) $row['cagettes'] : null,
            ];
        }

        return $map;
    }

    /**
     * Enregistre (ou met à jour) la préparation d'un point en transaction.
     *
     * @param list<array{produit_id: ?string, code_barres: ?string, libelle: string, quantite: int}> $lignes
     */
    public function enregistrer(
        string $affectationId,
        ?string $tourneeId,
        string $lieuId,
        string $date,
        ?int $cagettes,
        string $utilisateurId,
        array $lignes
    ): string {
        return self::enTransaction($this->pdo, function () use ($affectationId, $tourneeId, $lieuId, $date, $cagettes, $utilisateurId, $lignes): string {
            $existante = $this->trouverPourAffectationLieuDate($affectationId, $lieuId, $date);
            $id = $existante !== null ? (string) $existante['id'] : self::uuid();

            if ($existante === null) {
                $this->run(
                    "INSERT INTO preparations (id, entreprise_id, tournee_id, affectation_id, lieu_id, date, statut, cagettes, prepare_par, prepare_le)
                     VALUES (?, ?, ?, ?, ?, ?, 'prepare', ?, ?, NOW())",
                    [$id, $this->entreprise(), $tourneeId, $affectationId, $lieuId, $date, $cagettes, $utilisateurId]
                );
            } else {
                $this->run(
                    "UPDATE preparations
                     SET tournee_id = COALESCE(?, tournee_id), statut = 'prepare', cagettes = ?, prepare_par = ?, prepare_le = NOW()
                     WHERE entreprise_id = ? AND id = ?",
                    [$tourneeId, $cagettes, $utilisateurId, $this->entreprise(), $id]
                );
            }

            $this->run('DELETE FROM preparation_lignes WHERE preparation_id = ?', [$id]);
            foreach ($lignes as $pos => $ligne) {
                $this->run(
                    'INSERT INTO preparation_lignes (id, preparation_id, produit_id, code_barres, libelle, quantite, position)
                     VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [
                        self::uuid(),
                        $id,
                        $ligne['produit_id'],
                        $ligne['code_barres'],
                        $ligne['libelle'],
                        $ligne['quantite'],
                        $pos,
                    ]
                );
            }

            return $id;
        });
    }
}
