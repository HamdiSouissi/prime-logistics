<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * V1.7.0.5 — Bordereaux de collecte : numérotation BE-AAMMJJ-001 unique par entreprise,
 * suivi d'envoi atomique et réessais.
 */
final class BordereauxRepository extends Repository
{
    public static function tablePresente(\PDO $pdo): bool
    {
        static $presente = null;
        if ($presente === null) {
            $st = $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bordereaux'");
            $presente = (int) $st->fetchColumn() === 1;
        }

        return $presente;
    }

    public function trouver(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM bordereaux WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    public function parLivraison(string $livraisonId): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM bordereaux WHERE entreprise_id = ? AND livraison_id = ?',
            [$this->entreprise(), $livraisonId]
        );
    }

    /**
     * Crée le bordereau de la livraison dans la transaction courante (ou retourne l'existant).
     * Verrouille la ligne entreprise pour garantir l'unicité de `BE-AAMMJJ-001` en concurrence.
     */
    public function creerSiAbsent(string $livraisonId, string $date, ?string $email): array
    {
        $existant = $this->parLivraison($livraisonId);
        if ($existant !== null) {
            return $existant;
        }
        // Verrou court sur l'entreprise pour éviter deux numéros identiques au même instant.
        $this->run('SELECT id FROM entreprises WHERE id = ? FOR UPDATE', [$this->entreprise()]);
        $existant = $this->parLivraison($livraisonId);
        if ($existant !== null) {
            return $existant;
        }
        $prefixe = 'BE-' . date('ymd', (int) strtotime($date)) . '-';
        $ligne = $this->fetchOne(
            'SELECT MAX(CAST(SUBSTRING(numero, ?) AS UNSIGNED)) AS n FROM bordereaux WHERE entreprise_id = ? AND numero LIKE ?',
            [strlen($prefixe) + 1, $this->entreprise(), $prefixe . '%']
        );
        $numero = $prefixe . str_pad((string) ((int) ($ligne['n'] ?? 0) + 1), 3, '0', STR_PAD_LEFT);
        $id = self::uuid();
        $emailPropre = $email !== null && trim($email) !== '' ? mb_substr(trim($email), 0, 160) : null;
        $this->run(
            'INSERT INTO bordereaux (id, entreprise_id, livraison_id, numero, email, tentatives) VALUES (?, ?, ?, ?, ?, 0)',
            [$id, $this->entreprise(), $livraisonId, $numero, $emailPropre]
        );

        return $this->trouver($id) ?? [
            'id' => $id,
            'entreprise_id' => $this->entreprise(),
            'livraison_id' => $livraisonId,
            'numero' => $numero,
            'email' => $emailPropre,
            'envoye_le' => null,
            'tentatives' => 0,
            'derniere_tentative_le' => null,
        ];
    }

    /**
     * Réserve atomiquement une tentative d'envoi automatique :
     * un seul appel concurrent obtient true.
     */
    public function reserverEnvoiAuto(string $id): bool
    {
        $maj = $this->run(
            "UPDATE bordereaux
             SET tentatives = tentatives + 1, derniere_tentative_le = NOW()
             WHERE entreprise_id = ? AND id = ? AND envoye_le IS NULL AND email IS NOT NULL AND email <> ''
               AND tentatives < 5
               AND (derniere_tentative_le IS NULL OR derniere_tentative_le <= DATE_SUB(NOW(), INTERVAL 15 MINUTE))",
            [$this->entreprise(), $id]
        );

        return $maj->rowCount() === 1;
    }

    public function marquerEnvoye(string $id, ?string $email = null): void
    {
        if ($email !== null && trim($email) !== '') {
            $this->run(
                'UPDATE bordereaux SET envoye_le = NOW(), email = ? WHERE entreprise_id = ? AND id = ?',
                [mb_substr(trim($email), 0, 160), $this->entreprise(), $id]
            );

            return;
        }
        $this->run(
            'UPDATE bordereaux SET envoye_le = NOW() WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    /**
     * Bordereaux en attente d'envoi automatique à réessayer (max 5 essais, 15 min d'écart).
     *
     * @return list<array<string, mixed>>
     */
    public function aReessayer(int $limite = 10): array
    {
        return $this->fetchAll(
            "SELECT b.* FROM bordereaux b
             WHERE b.entreprise_id = ? AND b.envoye_le IS NULL AND b.email IS NOT NULL AND b.email <> ''
               AND b.tentatives < 5
               AND (b.derniere_tentative_le IS NULL OR b.derniere_tentative_le <= DATE_SUB(NOW(), INTERVAL 15 MINUTE))
               AND EXISTS (
                 SELECT 1 FROM medias m
                 WHERE m.entreprise_id = b.entreprise_id AND m.livraison_id = b.livraison_id
                   AND m.type = 'signature' AND m.recu_le IS NOT NULL AND m.chemin IS NOT NULL AND m.chemin <> ''
               )
             ORDER BY b.cree_le ASC LIMIT " . max(1, min(50, $limite)),
            [$this->entreprise()]
        );
    }

    /**
     * Bordereaux par liste d'identifiants de livraison.
     *
     * @param list<string> $livraisonIds
     * @return array<string, array<string, mixed>>
     */
    public function parLivraisons(array $livraisonIds): array
    {
        if ($livraisonIds === [] || !self::tablePresente($this->pdo)) {
            return [];
        }
        $ids = array_values(array_unique(array_filter($livraisonIds)));
        $marques = implode(', ', array_fill(0, count($ids), '?'));
        $rows = $this->fetchAll(
            "SELECT * FROM bordereaux WHERE entreprise_id = ? AND livraison_id IN ($marques)",
            [$this->entreprise(), ...$ids]
        );
        $map = [];
        foreach ($rows as $r) {
            $map[(string) $r['livraison_id']] = $r;
        }

        return $map;
    }
}
