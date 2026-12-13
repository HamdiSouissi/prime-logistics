<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Dépôt du catalogue produits et de l'historique des imports (V1.4).
 */
final class ProduitsRepository extends Repository
{
    /** @return list<array<string, mixed>> */
    public function catalogue(?string $depuis = null): array
    {
        if ($depuis !== null) {
            return $this->fetchAll(
                'SELECT id, code_barres, libelle, categorie, actif, cree_par_scan, maj_le
                 FROM produits
                 WHERE entreprise_id = ? AND maj_le > ?
                 ORDER BY libelle ASC',
                [$this->entreprise(), $depuis]
            );
        }

        return $this->fetchAll(
            'SELECT id, code_barres, libelle, categorie, actif, cree_par_scan, maj_le
             FROM produits
             WHERE entreprise_id = ?
             ORDER BY libelle ASC',
            [$this->entreprise()]
        );
    }

    public function trouverParId(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT id, code_barres, libelle, categorie, actif, cree_par_scan, maj_le
             FROM produits
             WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    public function trouverParCode(string $codeBarres): ?array
    {
        return $this->fetchOne(
            'SELECT id, code_barres, libelle, categorie, actif, cree_par_scan, maj_le
             FROM produits
             WHERE entreprise_id = ? AND code_barres = ?',
            [$this->entreprise(), $codeBarres]
        );
    }

    /** @return array<string, array{id: string, libelle: string, categorie: ?string, actif: int}> */
    public function indexParCode(): array
    {
        $rows = $this->fetchAll(
            'SELECT id, code_barres, libelle, categorie, actif
             FROM produits
             WHERE entreprise_id = ?',
            [$this->entreprise()]
        );
        $index = [];
        foreach ($rows as $row) {
            $index[(string) $row['code_barres']] = [
                'id' => (string) $row['id'],
                'libelle' => (string) $row['libelle'],
                'categorie' => $row['categorie'] !== null ? (string) $row['categorie'] : null,
                'actif' => (int) $row['actif'],
            ];
        }

        return $index;
    }

    public function creer(string $id, string $codeBarres, string $libelle, ?string $categorie, bool $creeParScan): void
    {
        $this->run(
            'INSERT INTO produits (id, entreprise_id, code_barres, libelle, categorie, actif, cree_par_scan)
             VALUES (?, ?, ?, ?, ?, 1, ?)',
            [$id, $this->entreprise(), $codeBarres, $libelle, $categorie, $creeParScan ? 1 : 0]
        );
    }

    public function modifier(string $id, string $codeBarres, string $libelle, ?string $categorie): void
    {
        $this->run(
            'UPDATE produits
             SET code_barres = ?, libelle = ?, categorie = ?, actif = 1, cree_par_scan = 0
             WHERE entreprise_id = ? AND id = ?',
            [$codeBarres, $libelle, $categorie, $this->entreprise(), $id]
        );
    }

    public function desactiver(string $id): void
    {
        $this->run(
            'UPDATE produits SET actif = 0 WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    /**
     * Applique un import analysé en transaction.
     *
     * @param list<array{code_barres: string, libelle: string, categorie: ?string}> $nouveaux
     * @param list<array{id: string, libelle: string, categorie: ?string}> $maj
     * @param list<array{ligne: int, message: string}> $erreurs
     */
    public function appliquerImport(
        string $fichier,
        array $nouveaux,
        array $maj,
        array $erreurs,
        ?string $utilisateurId
    ): void {
        self::enTransaction($this->pdo, function () use ($fichier, $nouveaux, $maj, $erreurs, $utilisateurId): void {
            foreach ($nouveaux as $item) {
                $this->run(
                    'INSERT INTO produits (id, entreprise_id, code_barres, libelle, categorie, actif, cree_par_scan)
                     VALUES (?, ?, ?, ?, ?, 1, 0)
                     ON DUPLICATE KEY UPDATE libelle = VALUES(libelle), categorie = VALUES(categorie), actif = 1, cree_par_scan = 0',
                    [self::uuid(), $this->entreprise(), $item['code_barres'], $item['libelle'], $item['categorie']]
                );
            }
            foreach ($maj as $item) {
                $this->run(
                    'UPDATE produits SET libelle = ?, categorie = ?, actif = 1, cree_par_scan = 0
                     WHERE entreprise_id = ? AND id = ?',
                    [$item['libelle'], $item['categorie'], $this->entreprise(), $item['id']]
                );
            }
            $this->run(
                'INSERT INTO produits_imports (id, entreprise_id, fichier, nouveaux, mis_a_jour, erreurs, importe_le, importe_par)
                 VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)',
                [
                    self::uuid(),
                    $this->entreprise(),
                    mb_substr($fichier, 0, 160),
                    count($nouveaux),
                    count($maj),
                    json_encode($erreurs, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                    $utilisateurId,
                ]
            );
        });
    }

    public function dernierImport(): ?array
    {
        $row = $this->fetchOne(
            'SELECT id, fichier, nouveaux, mis_a_jour, erreurs, importe_le, importe_par
             FROM produits_imports
             WHERE entreprise_id = ?
             ORDER BY importe_le DESC
             LIMIT 1',
            [$this->entreprise()]
        );
        if ($row === null) {
            return null;
        }
        $row['nouveaux'] = (int) $row['nouveaux'];
        $row['mis_a_jour'] = (int) $row['mis_a_jour'];
        $row['erreurs'] = json_decode((string) $row['erreurs'], true) ?: [];

        return $row;
    }
}
