<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * Dépôt des chargements au dépôt et comptages de cagettes (V1.4).
 */
final class ChargementsRepository extends Repository
{
    /** @param 'depart'|'retour' $type */
    public function trouverParTournee(string $tourneeId, string $type = 'depart'): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM chargements WHERE entreprise_id = ? AND tournee_id = ? AND type = ?',
            [$this->entreprise(), $tourneeId, $type]
        );
    }

    public function trouverParId(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM chargements WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    /** @param array<string, mixed> $reponses mesures du chargement, par code d'action */
    public function enregistrerReponses(string $chargementId, array $reponses): void
    {
        $this->run(
            'UPDATE chargements SET reponses = ? WHERE entreprise_id = ? AND id = ?',
            [json_encode((object) $reponses, JSON_UNESCAPED_UNICODE), $this->entreprise(), $chargementId]
        );
    }

    /** @return array<string, int> arret_id => nombre */
    public function cagettesDe(string $chargementId): array
    {
        $rows = $this->fetchAll(
            'SELECT arret_id, nombre FROM chargement_cagettes WHERE chargement_id = ?',
            [$chargementId]
        );
        $map = [];
        foreach ($rows as $row) {
            $map[(string) $row['arret_id']] = (int) $row['nombre'];
        }

        return $map;
    }

    public function cagettesPourArret(string $chargementId, string $arretId): ?int
    {
        $row = $this->fetchOne(
            'SELECT nombre FROM chargement_cagettes WHERE chargement_id = ? AND arret_id = ?',
            [$chargementId, $arretId]
        );

        return $row === null ? null : (int) $row['nombre'];
    }

    /**
     * Enregistre l'instantané complet du chargement en transaction.
     *
     * @param array<string, mixed> $chargement
     * @param array<string, int> $cagettes
     */
    public function enregistrerInstantane(array $chargement, array $cagettes): void
    {
        self::enTransaction($this->pdo, function () use ($chargement, $cagettes): void {
            $id = (string) $chargement['id'];
            $exist = $this->trouverParId($id);
            if ($exist === null) {
                $type = ($chargement['type'] ?? 'depart') === 'retour' ? 'retour' : 'depart';
                $this->run(
                    'INSERT INTO chargements (id, entreprise_id, tournee_id, type, protocole_id, debut, fin, statut)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    [
                        $id,
                        $this->entreprise(),
                        $chargement['tournee_id'],
                        $type,
                        $chargement['protocole_id'],
                        $chargement['debut'],
                        $chargement['fin'],
                        $chargement['statut'],
                    ]
                );
            } else {
                $revenirEnCours = (string) $chargement['statut'] === 'en_cours';
                // Verrou atomique : un chargement validé entre-temps ne repasse jamais « en cours ».
                $maj = $this->run(
                    'UPDATE chargements SET fin = ?, statut = ? WHERE entreprise_id = ? AND id = ?'
                    . ($revenirEnCours ? " AND statut <> 'valide'" : ''),
                    [
                        $chargement['fin'],
                        $chargement['statut'],
                        $this->entreprise(),
                        $id,
                    ]
                );
                if ($revenirEnCours && $maj->rowCount() === 0 && (string) ($this->trouverParId($id)['statut'] ?? '') === 'valide') {
                    throw new ElementVerrouilleException('Chargement validé.');
                }
            }

            $this->run('DELETE FROM chargement_cagettes WHERE chargement_id = ?', [$id]);
            foreach ($cagettes as $arretId => $nombre) {
                $this->run(
                    'INSERT INTO chargement_cagettes (chargement_id, arret_id, nombre) VALUES (?, ?, ?)',
                    [$id, $arretId, $nombre]
                );
            }
        });
    }
}
