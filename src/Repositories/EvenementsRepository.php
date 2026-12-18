<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * File d'événements terrain reçue par tours.sync. L'UUID fourni par le
 * téléphone est la clé primaire : déjà reçu = ignoré mais accusé (idempotence).
 */
final class EvenementsRepository extends Repository
{
    /**
     * Insère l'événement s'il est inconnu ; renvoie true si la ligne est
     * nouvelle, false si l'UUID était déjà présent (doublon ignoré).
     */
    public function insert(string $id, ?string $tourneeId, string $type, ?array $contenu, ?string $heureTelephone): bool
    {
        $statement = $this->pdo->prepare(
            'INSERT IGNORE INTO evenements (id, entreprise_id, tournee_id, type, contenu, heure_telephone)
             VALUES (?, ?, ?, ?, ?, ?)'
        );
        $statement->execute([
            $id,
            $this->entreprise(),
            $tourneeId,
            $type,
            $contenu === null ? null : json_encode($contenu, JSON_UNESCAPED_UNICODE),
            $heureTelephone,
        ]);

        if ($statement->rowCount() === 1) {
            return true;
        }
        // Audit SEC-13 : UUID déjà présent mais dans une autre entreprise → refus,
        // et non « doublon » (qui confirmerait l'existence de l'événement).
        if (!$this->existe($id)) {
            throw new IdentifiantPrisException('Identifiant d’événement indisponible.');
        }

        return false;
    }

    public function existe(string $id): bool
    {
        return $this->fetchOne('SELECT id FROM evenements WHERE id = ? AND entreprise_id = ?', [$id, $this->entreprise()]) !== null;
    }

    /** Remplit utilisateur_id sur un événement. */
    public function setUtilisateur(string $id, string $utilisateurId): void
    {
        $this->run(
            'UPDATE evenements SET utilisateur_id = ? WHERE id = ? AND entreprise_id = ?',
            [$utilisateurId, $id, $this->entreprise()]
        );
    }

    /**
     * Événements déjà reçus pour une tournée, dans l'ordre des heures du
     * téléphone (rejeu des événements arrivés avant leur arrêt ou leur pause).
     * @param list<string> $types
     * @return list<array{id: string, contenu: array<string, mixed>}>
     */
    public function pourTournee(string $tourneeId, array $types): array
    {
        if ($types === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($types), '?'));
        $rows = $this->fetchAll(
            'SELECT id, contenu FROM evenements
             WHERE entreprise_id = ? AND tournee_id = ? AND type IN (' . $marques . ')
             ORDER BY heure_telephone, recu_le',
            [$this->entreprise(), $tourneeId, ...$types]
        );
        $events = [];
        foreach ($rows as $row) {
            $contenu = json_decode((string) $row['contenu'], true);
            if (is_array($contenu)) {
                $events[] = ['id' => (string) $row['id'], 'contenu' => $contenu];
            }
        }

        return $events;
    }

    /**
     * Géométrie par trajet et retard trafic du plan enregistré au départ (V1.3 Lot E-bis + V1.3.3).
     * @param list<string> $tourneeIds
     * @return array<string, array{legs: list<array<string, mixed>>, trafficDelayS?: int}>
     */
    public function plansParTournees(array $tourneeIds): array
    {
        if ($tourneeIds === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($tourneeIds), '?'));
        $rows = $this->fetchAll(
            'SELECT tournee_id, contenu FROM evenements
             WHERE entreprise_id = ? AND type = \'depart\' AND tournee_id IN (' . $marques . ')
             ORDER BY recu_le DESC',
            [$this->entreprise(), ...$tourneeIds]
        );
        $plans = [];
        foreach ($rows as $row) {
            $tid = (string) ($row['tournee_id'] ?? '');
            if ($tid === '' || isset($plans[$tid])) {
                continue;
            }
            $contenu = json_decode((string) ($row['contenu'] ?? ''), true);
            $planData = is_array($contenu['data']['plan'] ?? null) ? $contenu['data']['plan'] : [];
            $legsRaw = $planData['legs'] ?? null;
            $legs = is_array($legsRaw) && $legsRaw !== [] ? array_values($legsRaw) : [];
            $traficRaw = $planData['trafic_retard_s'] ?? null;
            $hasTrafic = is_int($traficRaw) || is_float($traficRaw)
                || (is_string($traficRaw) && is_numeric($traficRaw));

            if ($legs !== [] || $hasTrafic) {
                $plan = ['legs' => $legs];
                if ($hasTrafic) {
                    $plan['trafficDelayS'] = (int) round((float) $traficRaw);
                }
                $plans[$tid] = $plan;
            }
        }

        return $plans;
    }

    /** Mémorise l'arrêt auquel un événement a été rattaché (identifiant d'arrêt du téléphone différent). */
    public function setArret(string $id, string $arretId): void
    {
        $this->run(
            'UPDATE evenements SET arret_id = ? WHERE id = ? AND entreprise_id = ?',
            [$arretId, $id, $this->entreprise()]
        );
    }

    /** Arrêt auquel un événement précédent portant ce stopId a été rattaché, s'il existe. */
    public function arretAlias(string $tourneeId, string $stopId): ?string
    {
        $ligne = $this->fetchOne(
            'SELECT arret_id FROM evenements
             WHERE entreprise_id = ? AND tournee_id = ? AND arret_id IS NOT NULL
               AND JSON_UNQUOTE(JSON_EXTRACT(contenu, \'$.stopId\')) = ?
             LIMIT 1',
            [$this->entreprise(), $tourneeId, $stopId]
        );

        return $ligne !== null ? (string) $ligne['arret_id'] : null;
    }

    /** Marque un événement refusé : la ligne reste (idempotence du rejeu) avec le motif du refus. */
    public function marquerRefuse(string $id, string $motif): void
    {
        $this->run(
            'UPDATE evenements SET contenu = JSON_SET(COALESCE(contenu, JSON_OBJECT()), \'$.refus\', ?) WHERE id = ? AND entreprise_id = ?',
            [$motif, $id, $this->entreprise()]
        );
    }

    /** Rattache l'événement à sa tournée une fois celle-ci reconstruite. */
    public function setTournee(string $id, string $tourneeId): void
    {
        $this->run(
            'UPDATE evenements SET tournee_id = ? WHERE id = ? AND entreprise_id = ?',
            [$tourneeId, $id, $this->entreprise()]
        );
    }
}
