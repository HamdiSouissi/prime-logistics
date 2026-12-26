<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * V1.7.0.6 — Accès SQL aux brouillons et versions publiées de l'activité « Personnalisé ».
 */
final class DeroulesRepository extends Repository
{
    /** @return array<string, mixed>|null */
    public function lireBrouillon(bool $verrou = false): ?array
    {
        $row = $this->fetchOne(
            'SELECT b.entreprise_id, b.contenu, b.revision, b.base_version, b.maj_le, b.maj_par,
                    u.nom AS maj_par_nom
             FROM deroules_brouillons b
             LEFT JOIN utilisateurs u ON u.id = b.maj_par AND u.entreprise_id = b.entreprise_id
             WHERE b.entreprise_id = ?' . ($verrou ? ' FOR UPDATE' : ''),
            [$this->entreprise()]
        );
        if ($row === null) {
            return null;
        }
        $row['contenu'] = json_decode((string) $row['contenu'], true) ?: [];
        $row['revision'] = (int) $row['revision'];
        $row['base_version'] = $row['base_version'] !== null ? (int) $row['base_version'] : null;

        return $row;
    }

    /**
     * Crée ou remplace le brouillon (revision = 1 ou revision + 1).
     *
     * @param array<string, mixed> $contenu
     * @return array<string, mixed>
     */
    public function creerOuRemplacerBrouillon(array $contenu, ?int $baseVersion, ?string $utilisateurId): array
    {
        $json = json_encode($contenu, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $this->run(
            'INSERT INTO deroules_brouillons (entreprise_id, contenu, revision, base_version, maj_le, maj_par)
             VALUES (?, ?, 1, ?, NOW(), ?)
             ON DUPLICATE KEY UPDATE
               contenu = VALUES(contenu),
               revision = revision + 1,
               base_version = VALUES(base_version),
               maj_le = NOW(),
               maj_par = VALUES(maj_par)',
            [$this->entreprise(), $json, $baseVersion, $utilisateurId]
        );

        return $this->lireBrouillon() ?? [];
    }

    /**
     * Met à jour le brouillon si `revision` correspond (verrou optimiste).
     * Renvoie true si enregistré, false en cas de conflit de révision.
     *
     * @param array<string, mixed> $contenu
     */
    public function mettreAJourBrouillon(array $contenu, int $revisionAttendue, ?string $utilisateurId): bool
    {
        $json = json_encode($contenu, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $st = $this->pdo->prepare(
            'UPDATE deroules_brouillons
             SET contenu = ?, revision = revision + 1, maj_le = NOW(), maj_par = ?
             WHERE entreprise_id = ? AND revision = ?'
        );
        $st->execute([$json, $utilisateurId, $this->entreprise(), $revisionAttendue]);

        return $st->rowCount() === 1;
    }

    public function majBaseVersionBrouillon(int $numero, ?string $utilisateurId): void
    {
        $this->run(
            'UPDATE deroules_brouillons SET base_version = ?, revision = revision + 1, maj_le = NOW(), maj_par = ?
             WHERE entreprise_id = ?',
            [$numero, $utilisateurId, $this->entreprise()]
        );
    }

    /** @return list<array<string, mixed>> liste des versions sans le contenu JSON */
    public function listeVersions(): array
    {
        $rows = $this->fetchAll(
            'SELECT id, numero, note, publie_le, publie_par, publie_par_nom
             FROM deroules_versions
             WHERE entreprise_id = ?
             ORDER BY numero DESC',
            [$this->entreprise()]
        );
        foreach ($rows as &$r) {
            $r['numero'] = (int) $r['numero'];
        }

        return $rows;
    }

    /** @return array<string, mixed>|null */
    public function trouverVersion(int $numero): ?array
    {
        $row = $this->fetchOne(
            'SELECT id, numero, contenu, note, publie_le, publie_par, publie_par_nom
             FROM deroules_versions
             WHERE entreprise_id = ? AND numero = ?',
            [$this->entreprise(), $numero]
        );
        if ($row === null) {
            return null;
        }
        $row['numero'] = (int) $row['numero'];
        $row['contenu'] = json_decode((string) $row['contenu'], true) ?: [];

        return $row;
    }

    /** @return array<string, mixed>|null */
    public function derniereVersion(bool $verrou = false): ?array
    {
        $row = $this->fetchOne(
            'SELECT id, numero, contenu, note, publie_le, publie_par, publie_par_nom
             FROM deroules_versions
             WHERE entreprise_id = ?
             ORDER BY numero DESC LIMIT 1' . ($verrou ? ' FOR UPDATE' : ''),
            [$this->entreprise()]
        );
        if ($row === null) {
            return null;
        }
        $row['numero'] = (int) $row['numero'];
        $row['contenu'] = json_decode((string) $row['contenu'], true) ?: [];

        return $row;
    }

    /**
     * @param array<string, mixed> $contenu
     */
    public function insererVersion(int $numero, array $contenu, ?string $note, ?string $utilisateurId, ?string $utilisateurNom): string
    {
        $id = self::uuid();
        $json = json_encode($contenu, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $this->run(
            'INSERT INTO deroules_versions (id, entreprise_id, numero, contenu, note, publie_le, publie_par, publie_par_nom)
             VALUES (?, ?, ?, ?, ?, NOW(), ?, ?)',
            [$id, $this->entreprise(), $numero, $json, $note, $utilisateurId, $utilisateurNom]
        );

        return $id;
    }
}
