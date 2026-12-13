<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class UtilisateursRepository extends Repository
{
    public function findByEmail(string $email): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM utilisateurs WHERE entreprise_id = ? AND email = ?',
            [$this->entreprise(), $email]
        );
    }

    public function find(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM utilisateurs WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    public function list(): array
    {
        return $this->fetchAll(
            'SELECT id, nom, email, telephone, role, actif, doit_changer_mdp, derniere_connexion, cree_le
             FROM utilisateurs WHERE entreprise_id = ? ORDER BY nom',
            [$this->entreprise()]
        );
    }

    public function listActifs(): array
    {
        return $this->fetchAll(
            'SELECT id, nom, email, role FROM utilisateurs
             WHERE entreprise_id = ? AND actif = 1 ORDER BY nom',
            [$this->entreprise()]
        );
    }

    public function create(array $utilisateur): string
    {
        $id = $utilisateur['id'] ?? self::uuid();
        $this->run(
            'INSERT INTO utilisateurs (id, entreprise_id, nom, email, telephone, password_hash, role, actif, doit_changer_mdp)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $id,
                $this->entreprise(),
                $utilisateur['nom'],
                $utilisateur['email'],
                $utilisateur['telephone'] ?? null,
                $utilisateur['password_hash'],
                $utilisateur['role'],
                !empty($utilisateur['actif']) ? 1 : 0,
                !empty($utilisateur['doit_changer_mdp']) ? 1 : 0,
            ]
        );

        return $id;
    }

    /** @param array<string, mixed> $fields Colonnes autorisées uniquement. */
    public function update(string $id, array $fields): void
    {
        $allowed = ['nom', 'email', 'telephone', 'password_hash', 'role', 'actif', 'doit_changer_mdp', 'derniere_connexion'];
        $sets = [];
        $params = [];
        foreach ($allowed as $column) {
            if (array_key_exists($column, $fields)) {
                $sets[] = $column . ' = ?';
                $params[] = $fields[$column];
            }
        }
        if ($sets === []) {
            return;
        }
        $this->run(
            'UPDATE utilisateurs SET ' . implode(', ', $sets) . ' WHERE entreprise_id = ? AND id = ?',
            [...$params, $this->entreprise(), $id]
        );
    }

    /** Nombre d'administrateurs actifs (protège la désactivation du dernier). */
    public function countAdminsActifs(): int
    {
        return (int) $this->fetchOne(
            "SELECT COUNT(*) AS total FROM utilisateurs
             WHERE entreprise_id = ? AND role = 'admin' AND actif = 1",
            [$this->entreprise()]
        )['total'];
    }

    public function touchConnexion(string $id): void
    {
        $this->run(
            'UPDATE utilisateurs SET derniere_connexion = NOW() WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    /**
     * Retourne l'adresse de domicile de l'utilisateur courant uniquement, ou null.
     *
     * @return array{label: string, lat: float, lng: float}|null
     */
    public function domicileDe(string $userId): ?array
    {
        try {
            $row = $this->fetchOne(
                'SELECT domicile_libelle, domicile_lat, domicile_lng
                 FROM utilisateurs WHERE entreprise_id = ? AND id = ?',
                [$this->entreprise(), $userId]
            );
        } catch (\PDOException) {
            return null; // Base pas encore migrée (012) : dégradation douce.
        }
        if ($row === null || $row['domicile_libelle'] === null
            || $row['domicile_lat'] === null || $row['domicile_lng'] === null
        ) {
            return null;
        }

        return [
            'label' => (string) $row['domicile_libelle'],
            'lat' => (float) $row['domicile_lat'],
            'lng' => (float) $row['domicile_lng'],
        ];
    }

    public function enregistrerDomicile(string $userId, string $label, float $lat, float $lng): void
    {
        $this->run(
            'UPDATE utilisateurs
             SET domicile_libelle = ?, domicile_lat = ?, domicile_lng = ?, domicile_modifie_le = NOW()
             WHERE entreprise_id = ? AND id = ?',
            [$label, $lat, $lng, $this->entreprise(), $userId]
        );
    }

    public function supprimerDomicile(string $userId): void
    {
        $this->run(
            'UPDATE utilisateurs
             SET domicile_libelle = NULL, domicile_lat = NULL, domicile_lng = NULL, domicile_modifie_le = NOW()
             WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $userId]
        );
    }
}
