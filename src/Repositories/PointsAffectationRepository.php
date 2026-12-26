<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * V1.6 — Points réels d'une affectation : points de la tournée type, moins les
 * points retirés, plus les points ajoutés (table affectations_points), puis
 * l'ordre personnalisé du chauffeur. La tournée type n'est jamais modifiée.
 */
final class PointsAffectationRepository extends Repository
{
    private static ?bool $tablePresente = null;

    /** Sans la migration 023, l'application garde son comportement d'avant. */
    public function tablePresente(): bool
    {
        if (self::$tablePresente === null) {
            $ligne = $this->fetchOne(
                'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
                ['affectations_points']
            );
            self::$tablePresente = (int) ($ligne['n'] ?? 0) === 1;
        }

        return self::$tablePresente;
    }

    /**
     * @param list<array<string, mixed>> $affectations lignes avec id, tournee_type_id, ordre_chauffeur_json (facultatif)
     * @return array<string, list<array<string, mixed>>> lieux par identifiant d'affectation
     */
    public function lieuxEffectifs(array $affectations): array
    {
        $typeIds = [];
        $affIds = [];
        foreach ($affectations as $aff) {
            $typeIds[] = (string) $aff['tournee_type_id'];
            $affIds[] = (string) $aff['id'];
        }
        $base = (new TourneesTypesRepository($this->pdo, $this->entreprise()))->lieuxParTournees($typeIds);
        $ecarts = [];
        if ($affIds !== [] && $this->tablePresente()) {
            $marques = implode(', ', array_fill(0, count($affIds), '?'));
            $lignes = $this->fetchAll(
                "SELECT ap.affectation_id, ap.lieu_id, ap.action, ap.position
                 FROM affectations_points ap
                 JOIN affectations a ON a.id = ap.affectation_id AND a.entreprise_id = ?
                 WHERE ap.affectation_id IN ($marques)
                 ORDER BY ap.cree_le, ap.lieu_id",
                [$this->entreprise(), ...$affIds]
            );
            foreach ($lignes as $l) {
                $ecarts[(string) $l['affectation_id']][] = $l;
            }
        }
        // Lieux ajoutés : une seule requête pour tous.
        $lieuxAjoutes = [];
        $idsAjoutes = [];
        foreach ($ecarts as $liste) {
            foreach ($liste as $l) {
                if ($l['action'] === 'ajoute') {
                    $idsAjoutes[(string) $l['lieu_id']] = true;
                }
            }
        }
        if ($idsAjoutes !== []) {
            $ids = array_keys($idsAjoutes);
            $marques = implode(', ', array_fill(0, count($ids), '?'));
            $rows = $this->fetchAll(
                "SELECT l.id, l.nom, l.numero, l.telephone, l.email, l.informations, l.adresse,
                        l.lat, l.lng, l.type, l.favori, l.archive, l.enseigne, l.creneau_debut, l.creneau_fin, l.duree_apprise_min
                 FROM lieux l WHERE l.entreprise_id = ? AND l.archive = 0 AND l.id IN ($marques)",
                [$this->entreprise(), ...$ids]
            );
            foreach ($rows as $r) {
                $lieuxAjoutes[(string) $r['id']] = $r;
            }
        }

        $resultat = [];
        foreach ($affectations as $aff) {
            $affId = (string) $aff['id'];
            $lieux = $base[(string) $aff['tournee_type_id']] ?? [];
            $retires = [];
            foreach ($ecarts[$affId] ?? [] as $e) {
                if ($e['action'] === 'retire') {
                    $retires[(string) $e['lieu_id']] = true;
                }
            }
            if ($retires !== []) {
                $lieux = array_values(array_filter($lieux, static fn (array $l): bool => !isset($retires[(string) $l['id']])));
            }
            $presents = [];
            foreach ($lieux as $l) {
                $presents[(string) $l['id']] = true;
            }
            foreach ($ecarts[$affId] ?? [] as $e) {
                if ($e['action'] !== 'ajoute') {
                    continue;
                }
                $lieuId = (string) $e['lieu_id'];
                if (isset($presents[$lieuId]) || !isset($lieuxAjoutes[$lieuId])) {
                    continue;
                }
                $lieu = $lieuxAjoutes[$lieuId];
                $position = $e['position'] !== null ? max(0, (int) $e['position']) : null;
                if ($position === null || $position >= count($lieux)) {
                    $lieux[] = $lieu;
                } else {
                    array_splice($lieux, $position, 0, [$lieu]);
                }
                $presents[$lieuId] = true;
            }
            $resultat[$affId] = AffectationsRepository::appliquerOrdreChauffeur(
                $lieux,
                isset($aff['ordre_chauffeur_json']) ? (string) $aff['ordre_chauffeur_json'] : null
            );
            if (!empty($aff['date'])) {
                $resultat[$affId] = DemandesRepository::appliquerCreneauxEffectifs(
                    $this->pdo,
                    $this->entreprise(),
                    (string) $aff['date'],
                    $resultat[$affId],
                    'id'
                );
            }
        }

        return $resultat;
    }

    /** Pose un retrait ou un ajout ; un retour A → B → A supprime la ligne opposée au lieu d'en ajouter une. */
    public function retirer(string $affectationId, string $lieuId, ?string $par, bool $dansTypeBase): void
    {
        $existante = $this->fetchOne(
            'SELECT ap.action FROM affectations_points ap JOIN affectations a ON a.id = ap.affectation_id AND a.entreprise_id = ?
             WHERE ap.affectation_id = ? AND ap.lieu_id = ?',
            [$this->entreprise(), $affectationId, $lieuId]
        );
        if ($existante !== null && $existante['action'] === 'ajoute') {
            $this->run('DELETE FROM affectations_points WHERE affectation_id = ? AND lieu_id = ?', [$affectationId, $lieuId]);

            return;
        }
        if ($dansTypeBase && $existante === null) {
            $this->run(
                'INSERT INTO affectations_points (affectation_id, lieu_id, action, cree_par) VALUES (?, ?, \'retire\', ?)',
                [$affectationId, $lieuId, $par]
            );
        }
    }

    public function ajouter(string $affectationId, string $lieuId, ?int $position, ?string $par, bool $dansTypeBase): void
    {
        $existante = $this->fetchOne(
            'SELECT ap.action FROM affectations_points ap JOIN affectations a ON a.id = ap.affectation_id AND a.entreprise_id = ?
             WHERE ap.affectation_id = ? AND ap.lieu_id = ?',
            [$this->entreprise(), $affectationId, $lieuId]
        );
        if ($existante !== null && $existante['action'] === 'retire') {
            $this->run('DELETE FROM affectations_points WHERE affectation_id = ? AND lieu_id = ?', [$affectationId, $lieuId]);

            return;
        }
        if ($dansTypeBase || $existante !== null) {
            return;
        }
        $this->run(
            'INSERT INTO affectations_points (affectation_id, lieu_id, action, position, cree_par) VALUES (?, ?, \'ajoute\', ?, ?)',
            [$affectationId, $lieuId, $position, $par]
        );
    }

    /** Le lieu fait-il partie des points de la tournée type de l'affectation ? */
    public function dansTypeBase(string $affectationId, string $lieuId): bool
    {
        return $this->fetchOne(
            'SELECT 1 FROM tournees_types_lieux ttl
             JOIN affectations a ON a.tournee_type_id = ttl.tournee_type_id AND a.entreprise_id = ?
             WHERE a.id = ? AND ttl.lieu_id = ? AND ttl.archive = 0',
            [$this->entreprise(), $affectationId, $lieuId]
        ) !== null;
    }

    /**
     * Lieux explicitement retirés d'une affectation avant le départ (action = 'retire').
     *
     * @return array<string, true>
     */
    public function lieuxRetires(string $affectationId): array
    {
        if (!$this->tablePresente()) {
            return [];
        }
        $rows = $this->fetchAll(
            "SELECT ap.lieu_id
             FROM affectations_points ap
             JOIN affectations a ON a.id = ap.affectation_id AND a.entreprise_id = ?
             WHERE ap.affectation_id = ? AND ap.action = 'retire'",
            [$this->entreprise(), $affectationId]
        );
        $retires = [];
        foreach ($rows as $r) {
            $retires[(string) $r['lieu_id']] = true;
        }

        return $retires;
    }

    /**
     * Lieux explicitement ajoutés à une affectation avant le départ (action = 'ajoute').
     *
     * @return array<string, true>
     */
    public function lieuxAjoutes(string $affectationId): array
    {
        if (!$this->tablePresente()) {
            return [];
        }
        $rows = $this->fetchAll(
            "SELECT ap.lieu_id
             FROM affectations_points ap
             JOIN affectations a ON a.id = ap.affectation_id AND a.entreprise_id = ?
             WHERE ap.affectation_id = ? AND ap.action = 'ajoute'",
            [$this->entreprise(), $affectationId]
        );
        $ajoutes = [];
        foreach ($rows as $r) {
            $ajoutes[(string) $r['lieu_id']] = true;
        }

        return $ajoutes;
    }
}
