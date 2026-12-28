<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Support\CouleursTournees;

use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Repositories\PointsAffectationRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Services\Statistiques\CacheStatistiques;

/**
 * V1.6 — Déplacement d'un point non livré d'une tournée à une autre (admin, dispatcher).
 * Règles : docs/PROMPT-V1.6 §2.1. Tout ou rien, rejouable avec le même operation_id.
 * La tournée type n'est JAMAIS modifiée par un déplacement « jour » (table affectations_points).
 */
final class DeplacementPointService
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly string $entrepriseId,
        private readonly ?RoutingProvider $routing = null
    ) {
    }

    /** @return array<string, mixed>|null */
    private function ligne(string $sql, array $params): ?array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($params);
        $r = $st->fetch(\PDO::FETCH_ASSOC);

        return $r === false ? null : $r;
    }

    /** @return list<array<string, mixed>> */
    private function lignes(string $sql, array $params): array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($params);

        return $st->fetchAll(\PDO::FETCH_ASSOC);
    }

    private function tableExiste(string $nom): bool
    {
        $r = $this->ligne('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [$nom]);

        return (int) ($r['n'] ?? 0) === 1;
    }

    /** Affectation + tournée réelle (si démarrée) à partir d'une référence {affectation_id | tournee_id}. */
    private function resoudre(array $ref, bool $verrou = false): ?array
    {
        $affId = is_string($ref['affectation_id'] ?? null) ? trim((string) $ref['affectation_id']) : '';
        $tourId = is_string($ref['tournee_id'] ?? null) ? trim((string) $ref['tournee_id']) : '';
        if ($affId === '' && $tourId !== '') {
            $t = $this->ligne(
                'SELECT t.id, t.affectation_id, t.statut, t.depart_reel, t.fin_reelle, t.date, t.chauffeur_id, t.tournee_type_id, t.tournee_type_nom, u.nom AS chauffeur_nom
                 FROM tournees t
                 LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
                 WHERE t.entreprise_id = ? AND t.id = ?' . ($verrou ? ' FOR UPDATE' : ''),
                [$this->entrepriseId, $tourId]
            );
            if ($t === null) {
                return null;
            }
            $affId = (string) ($t['affectation_id'] ?? '');
            if ($affId === '') {
                // Tournée sans affectation : acceptée directement par tournee_id.
                $demarree = (string) $t['statut'] === 'en_cours' && $t['fin_reelle'] === null;
                $terminee = (string) $t['statut'] === 'terminee' || $t['fin_reelle'] !== null;

                return [
                    'id' => null,
                    'date' => (string) $t['date'],
                    'statut' => $terminee ? 'terminee' : ($demarree ? 'en_cours' : (string) $t['statut']),
                    'chauffeur_id' => (string) ($t['chauffeur_id'] ?? ''),
                    'chauffeur_nom' => (string) ($t['chauffeur_nom'] ?? ''),
                    'tournee_type_id' => $t['tournee_type_id'] ?? null,
                    'tournee_type_nom' => (string) ($t['tournee_type_nom'] ?? 'Tournée'),
                    'tournee_type_ponctuelle' => 1,
                    'tournee' => $t,
                    'demarree' => $demarree,
                    'terminee' => $terminee,
                ];
            }
        }
        if ($affId === '') {
            return null;
        }
        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'tt.couleur' : 'NULL';
        $aff = $this->ligne(
            "SELECT a.*, tt.nom AS tournee_type_nom, {$colCouleur} AS tournee_type_couleur, tt.ponctuelle AS tournee_type_ponctuelle, u.nom AS chauffeur_nom
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.id = ?" . ($verrou ? ' FOR UPDATE' : ''),
            [$this->entrepriseId, $affId]
        );
        if ($aff === null) {
            return null;
        }
        $tournee = $this->ligne(
            'SELECT id, statut, depart_reel, fin_reelle FROM tournees WHERE entreprise_id = ? AND affectation_id = ? ORDER BY cree_le DESC LIMIT 1' . ($verrou ? ' FOR UPDATE' : ''),
            [$this->entrepriseId, $affId]
        );
        $aff['tournee'] = $tournee;
        $aff['demarree'] = $tournee !== null && (string) $tournee['statut'] === 'en_cours' && $tournee['fin_reelle'] === null;
        $aff['terminee'] = ($tournee !== null && ((string) $tournee['statut'] === 'terminee' || $tournee['fin_reelle'] !== null))
            || in_array((string) $aff['statut'], ['terminee', 'non_faite'], true);

        return $aff;
    }

    /**
     * Tournées d'arrivée possibles pour une date.
     *
     * @return list<array<string, mixed>>
     */
    public function tourneesCibles(string $date): array
    {
        $colCouleur = CouleursTournees::colonnePresente($this->pdo) ? 'tt.couleur' : 'NULL';
        $rows = $this->lignes(
            "SELECT a.*, tt.nom AS tournee_type_nom, {$colCouleur} AS tournee_type_couleur, tt.ponctuelle AS tournee_type_ponctuelle, u.nom AS chauffeur_nom
             FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.date = ? AND a.statut IN ('prevue','en_cours')
             ORDER BY a.depart_prevu, tt.nom",
            [$this->entrepriseId, $date]
        );
        if ($rows === []) {
            return [];
        }
        $effectifs = (new PointsAffectationRepository($this->pdo, $this->entrepriseId))->lieuxEffectifs($rows);
        $ids = array_map(static fn (array $r): string => (string) $r['id'], $rows);
        $marques = implode(', ', array_fill(0, count($ids), '?'));
        $tournees = [];
        foreach ($this->lignes(
            "SELECT id, affectation_id, statut, fin_reelle FROM tournees WHERE entreprise_id = ? AND affectation_id IN ($marques) ORDER BY cree_le ASC",
            [$this->entrepriseId, ...$ids]
        ) as $t) {
            $tournees[(string) $t['affectation_id']] = $t;
        }
        $restantsParTournee = [];
        $enCours = array_values(array_filter($tournees, static fn (array $t): bool => (string) $t['statut'] === 'en_cours' && $t['fin_reelle'] === null));
        if ($enCours !== []) {
            $tIds = array_map(static fn (array $t): string => (string) $t['id'], $enCours);
            $mq = implode(', ', array_fill(0, count($tIds), '?'));
            foreach ($this->lignes(
                "SELECT tournee_id, lieu_id FROM arrets WHERE entreprise_id = ? AND tournee_id IN ($mq) AND statut = 'prevu'",
                [$this->entrepriseId, ...$tIds]
            ) as $a) {
                $restantsParTournee[(string) $a['tournee_id']][] = (string) $a['lieu_id'];
            }
        }
        $typeIds = array_values(array_unique(array_map(static fn (array $r): string => (string) $r['tournee_type_id'], $rows)));
        $durees = [];
        try {
            $durees = (new TourTypeStatsService($this->pdo))->dureesEstimeesTourneesTypes($this->entrepriseId, $typeIds);
        } catch (\Throwable) {
            $durees = [];
        }
        $sortie = [];
        foreach ($rows as $r) {
            $affId = (string) $r['id'];
            $t = $tournees[$affId] ?? null;
            $demarree = $t !== null && (string) $t['statut'] === 'en_cours' && $t['fin_reelle'] === null;
            $lieuIds = $demarree
                ? ($restantsParTournee[(string) $t['id']] ?? [])
                : array_map(static fn (array $l): string => (string) $l['id'], $effectifs[$affId] ?? []);
            $depart = $r['depart_prevu'] !== null ? substr((string) $r['depart_prevu'], 0, 5) : null;
            $dureeS = (int) ($durees[(string) $r['tournee_type_id']] ?? 0);
            $fin = null;
            if ($depart !== null && $dureeS > 0) {
                $fin = '~' . ConflitHoraireService::minutesEnHeure(ConflitHoraireService::heureEnMinutes($depart) + (int) round($dureeS / 60));
            }
            $sortie[] = [
                'affectation_id' => $affId,
                'tournee_id' => $t !== null ? (string) $t['id'] : null,
                'tournee_type_id' => (string) $r['tournee_type_id'],
                'nom' => (string) $r['tournee_type_nom'],
                'couleur' => isset($r['tournee_type_couleur']) && is_string($r['tournee_type_couleur']) && $r['tournee_type_couleur'] !== '' ? (string) $r['tournee_type_couleur'] : null,
                'chauffeur_nom' => (string) $r['chauffeur_nom'],
                'statut' => $demarree ? 'en_cours' : 'prevue',
                'depart_prevu' => $depart,
                'points_restants' => count($lieuIds),
                'fin_estimee' => $fin,
                'ponctuelle' => !empty($r['tournee_type_ponctuelle']),
                'lieu_ids' => $lieuIds,
            ];
        }

        return $sortie;
    }

    /**
     * @param list<string> $lieuIds
     * @param array<string, mixed>|null $source
     * @param array<string, mixed> $cible
     * @return array<string, mixed>
     */
    public function deplacer(string $operationId, array $lieuIds, ?array $source, array $cible, string $portee, string $acteurId): array
    {
        $lieuIds = array_values(array_unique($lieuIds));
        $rejeu = $this->rejeu($operationId);
        if ($rejeu !== null) {
            return $rejeu;
        }
        $affSource = $source !== null ? $this->resoudre($source) : null;
        $affCible = $this->resoudre($cible);
        if ($affCible === null || ($source !== null && $affSource === null)) {
            throw new DeplacementException('TOURNEE_INTROUVABLE', 'Tournée introuvable.', 404);
        }
        if ($affSource !== null && (
            ($affSource['id'] !== null && (string) $affSource['id'] === (string) ($affCible['id'] ?? ''))
            || ($affSource['tournee'] !== null && $affCible['tournee'] !== null && (string) $affSource['tournee']['id'] === (string) $affCible['tournee']['id'])
        )) {
            throw new DeplacementException('MEME_TOURNEE', 'Le point est déjà dans cette tournée.', 409);
        }
        if (!in_array((string) $affCible['statut'], ['prevue', 'en_cours'], true) || (string) $affCible['date'] < date('Y-m-d')) {
            throw new DeplacementException('TOURNEE_CIBLE_INVALIDE', 'Cette tournée ne peut plus recevoir de point.', 409);
        }
        if ($portee === 'toujours') {
            return $this->deplacerPourToujours($lieuIds, $affSource, $affCible, $operationId, $acteurId);
        }

        // Position estimée, calculée AVANT la transaction (appel réseau OSRM).
        $positions = $this->positionsEstimees($lieuIds, $affCible);

        $pointsRepo = new PointsAffectationRepository($this->pdo, $this->entrepriseId);
        $arretsRepo = new ArretsRepository($this->pdo, $this->entrepriseId);
        $deplaces = 0;

        $this->pdo->beginTransaction();
        try {
            // Verrous triés par identifiant : pas d'interblocage entre deux dispatchers.
            $verrous = array_filter([(string) ($affSource['id'] ?? ''), (string) ($affCible['id'] ?? '')]);
            sort($verrous);
            foreach ($verrous as $id) {
                $this->ligne('SELECT id FROM affectations WHERE entreprise_id = ? AND id = ? FOR UPDATE', [$this->entrepriseId, $id]);
            }
            $verrousTours = array_filter([(string) ($affSource['tournee']['id'] ?? ''), (string) ($affCible['tournee']['id'] ?? '')]);
            sort($verrousTours);
            foreach ($verrousTours as $tid) {
                $this->ligne('SELECT id FROM tournees WHERE entreprise_id = ? AND id = ? FOR UPDATE', [$this->entrepriseId, $tid]);
            }
            // Relecture des états après le verrou.
            $affSource = $source !== null ? $this->resoudre($source, true) : null;
            $affCible = $this->resoudre($cible, true);
            if ($affCible === null || ($source !== null && $affSource === null)) {
                throw new DeplacementException('TOURNEE_INTROUVABLE', 'Tournée introuvable.', 404);
            }
            $rejeu = $this->rejeu($operationId);
            if ($rejeu !== null) {
                $this->pdo->rollBack();

                return $rejeu;
            }

            $effSource = ($affSource !== null && $affSource['id'] !== null) ? ($pointsRepo->lieuxEffectifs([$affSource])[(string) $affSource['id']] ?? []) : [];
            $effCible = $affCible['id'] !== null ? ($pointsRepo->lieuxEffectifs([$affCible])[(string) $affCible['id']] ?? []) : [];
            $idsSource = array_map(static fn (array $l): string => (string) $l['id'], $effSource);
            $idsCible = array_map(static fn (array $l): string => (string) $l['id'], $effCible);
            // V1.7 : arrêts par tournée.
            \PrimeLogistics\Services\Forfaits\Limites::verifierAjoutArrets(
                \PrimeLogistics\Services\Forfaits\Limites::verrou($this->pdo, $this->entrepriseId),
                count($idsCible),
                count(array_unique(array_merge($idsCible, $lieuIds)))
            );

            // 1) Contrôle de tous les points avant toute écriture (tout ou rien).
            $etats = [];
            foreach ($lieuIds as $lieuId) {
                $arret = null;
                $etat = 'avenir';
                if ($affSource !== null) {
                    if ($affSource['tournee'] !== null) {
                        $arret = $this->ligne(
                            "SELECT id, statut, arrivee_reelle, position FROM arrets
                             WHERE entreprise_id = ? AND tournee_id = ? AND lieu_id = ?
                             ORDER BY FIELD(statut,'prevu','echec','saute','fait'), position LIMIT 1 FOR UPDATE",
                            [$this->entrepriseId, (string) $affSource['tournee']['id'], $lieuId]
                        );
                    }
                    if ($arret === null && !in_array($lieuId, $idsSource, true)) {
                        throw new DeplacementException('POINT_INTROUVABLE', 'Ce point ne fait pas partie de la tournée d’origine.', 409);
                    }
                    if ($arret !== null) {
                        if ((string) $arret['statut'] === 'fait') {
                            throw new DeplacementException('POINT_LIVRE', 'Ce point est déjà livré.', 409);
                        }
                        if (!$affSource['terminee'] && (string) $arret['statut'] === 'prevu' && ($arret['arrivee_reelle'] !== null || $this->livraisonOuverte((string) $arret['id']))) {
                            throw new DeplacementException('POINT_EN_COURS', 'Le chauffeur est déjà sur place.', 409);
                        }
                        $etat = ($affSource['terminee'] || in_array((string) $arret['statut'], ['echec', 'saute'], true)) ? 'echec' : 'avenir';
                    } elseif ($affSource['terminee']) {
                        // Affectation terminée ou non faite sans arrêt enregistré : nouveau passage dans B, trace conservée dans A.
                        $etat = 'echec';
                    }
                }
                $etats[$lieuId] = ['etat' => $etat, 'arret' => $arret];
                if ($affCible['demarree']) {
                    $dejaLa = $this->ligne(
                        "SELECT id FROM arrets WHERE entreprise_id = ? AND tournee_id = ? AND lieu_id = ? AND statut = 'prevu' LIMIT 1",
                        [$this->entrepriseId, (string) $affCible['tournee']['id'], $lieuId]
                    );
                    if ($dejaLa !== null) {
                        throw new DeplacementException('POINT_DEJA_PRESENT', 'Ce point est déjà dans la tournée d’arrivée.', 409);
                    }
                } elseif (in_array($lieuId, $idsCible, true)) {
                    throw new DeplacementException('POINT_DEJA_PRESENT', 'Ce point est déjà dans la tournée d’arrivée.', 409);
                }
            }

            // 2) Application.
            $revisionSource = false;
            $revisionCible = false;
            foreach ($lieuIds as $lieuId) {
                $info = $etats[$lieuId];
                $cagettes = null;
                $arretSourceId = null;
                if ($affSource !== null) {
                    $arret = $info['arret'];
                    $arretSourceId = $arret !== null ? (string) $arret['id'] : null;
                    if ($info['etat'] === 'avenir') {
                        if ($affSource['id'] !== null) {
                            $dansBase = $pointsRepo->dansTypeBase((string) $affSource['id'], $lieuId);
                            $pointsRepo->retirer((string) $affSource['id'], $lieuId, $acteurId, $dansBase);
                        }
                        if ($arret !== null) {
                            $cagettes = $this->cagettesChargees((string) $affSource['tournee']['id'], (string) $arret['id']);
                            $this->pdo->prepare('DELETE FROM arrets WHERE entreprise_id = ? AND id = ?')->execute([$this->entrepriseId, (string) $arret['id']]);
                            $revisionSource = true;
                        }
                    }
                    // Échec / non visité : l'arrêt et sa trace restent dans la tournée d'origine.
                }
                $arretCibleId = null;
                if ($affCible['id'] !== null) {
                    $dansBaseCible = $pointsRepo->dansTypeBase((string) $affCible['id'], $lieuId);
                    $pointsRepo->ajouter((string) $affCible['id'], $lieuId, $positions[$lieuId] ?? null, $acteurId, $dansBaseCible);
                }
                if ($affCible['demarree']) {
                    $arretCibleId = Repository::uuid();
                    $pos = $this->positionReelleCible((string) $affCible['tournee']['id'], $positions[$lieuId] ?? null);
                    $this->pdo->prepare('UPDATE arrets SET position = position + 1 WHERE entreprise_id = ? AND tournee_id = ? AND position >= ?')
                        ->execute([$this->entrepriseId, (string) $affCible['tournee']['id'], $pos]);
                    $arretsRepo->upsert((string) $affCible['tournee']['id'], $arretCibleId, $lieuId, $pos);
                    $revisionCible = true;
                }
                $this->deplacerPreparation($lieuId, $affSource, $affCible, $info['etat'] === 'echec');
                $this->pdo->prepare(
                    'INSERT INTO points_deplacements (id, entreprise_id, lieu_id, affectation_source_id, tournee_source_id, arret_source_id,
                        affectation_cible_id, tournee_cible_id, arret_cible_id, cagettes, statut, cree_par)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'applique\', ?)'
                )->execute([
                    $operationId, $this->entrepriseId, $lieuId,
                    $affSource['id'] ?? null, $affSource['tournee']['id'] ?? null, $arretSourceId,
                    $affCible['id'], $affCible['tournee']['id'] ?? null, $arretCibleId,
                    $cagettes, $acteurId,
                ]);
                $deplaces++;
            }
            if ($revisionSource && $affSource !== null) {
                $this->recalerPositions((string) $affSource['tournee']['id']);
            }
            foreach ([[$affSource, $revisionSource], [$affCible, $revisionCible]] as [$a, $rev]) {
                if ($a !== null && $rev) {
                    $this->pdo->prepare('UPDATE tournees SET points_revision = points_revision + 1 WHERE entreprise_id = ? AND id = ?')
                        ->execute([$this->entrepriseId, (string) $a['tournee']['id']]);
                }
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        CacheStatistiques::invalider($this->entrepriseId);

        $estime = true;
        foreach ($lieuIds as $lieuId) {
            if (($positions[$lieuId] ?? null) === null) {
                $estime = false;
            }
        }
        $avertissements = [];
        if (!$estime) {
            $avertissements[] = 'Position estimée indisponible : le point a été placé à la fin.';
        }

        $replanification = false;
        foreach ($etats as $info) {
            if (($info['etat'] ?? '') === 'echec') {
                $replanification = true;
            }
        }
        return [
            'deplaces' => $deplaces,
            'position_estimee' => $estime,
            'replanification' => $replanification,
            'avertissements' => $avertissements,
            'source' => $affSource,
            'cible' => $affCible,
        ];
    }

    /**
     * V1.6 — Le terrain gagne : le chauffeur est vraiment arrivé à un point déplacé entre-temps.
     * Le déplacement passe à « annule_terrain », le point est retiré de la tournée d'arrivée
     * si le chauffeur n'y est pas encore arrivé (sinon les deux passages sont conservés).
     * Sans la migration 023, ne fait rien.
     */
    public function terrainGagne(string $tourId, string $arretId): void
    {
        try {
            $st = $this->pdo->prepare(
                "SELECT id, lieu_id, affectation_source_id, affectation_cible_id, arret_cible_id
                 FROM points_deplacements WHERE entreprise_id = ? AND arret_source_id = ? AND statut = 'applique'"
            );
            $st->execute([$this->entrepriseId, $arretId]);
            $lignes = $st->fetchAll(\PDO::FETCH_ASSOC);
        } catch (\PDOException) {
            return;
        }
        foreach ($lignes as $l) {
            $this->pdo->prepare("UPDATE points_deplacements SET statut = 'annule_terrain' WHERE entreprise_id = ? AND id = ? AND lieu_id = ?")
                ->execute([$this->entrepriseId, (string) $l['id'], (string) $l['lieu_id']]);
            $cibleArret = $l['arret_cible_id'] !== null ? (string) $l['arret_cible_id'] : null;
            $retire = true;
            if ($cibleArret !== null) {
                $c = $this->pdo->prepare("SELECT tournee_id, statut, arrivee_reelle FROM arrets WHERE entreprise_id = ? AND id = ?");
                $c->execute([$this->entrepriseId, $cibleArret]);
                $ligne = $c->fetch(\PDO::FETCH_ASSOC);
                if ($ligne !== false && ((string) $ligne['statut'] !== 'prevu' || $ligne['arrivee_reelle'] !== null)) {
                    $retire = false; // B y est déjà arrivé : les deux passages sont conservés.
                }
                if ($retire && $ligne !== false) {
                    $this->pdo->prepare('DELETE FROM arrets WHERE entreprise_id = ? AND id = ?')->execute([$this->entrepriseId, $cibleArret]);
                    $this->pdo->prepare('UPDATE tournees SET points_revision = points_revision + 1 WHERE entreprise_id = ? AND id = ?')
                        ->execute([$this->entrepriseId, (string) $ligne['tournee_id']]);
                }
            }
            if ($retire && $l['affectation_cible_id'] !== null) {
                // Le point n'est plus dans les points réels de la tournée d'arrivée.
                $pts = new PointsAffectationRepository($this->pdo, $this->entrepriseId);
                $pts->retirer((string) $l['affectation_cible_id'], (string) $l['lieu_id'], null, $pts->dansTypeBase((string) $l['affectation_cible_id'], (string) $l['lieu_id']));
                try {
                    $aff = $this->resoudre(['affectation_id' => (string) $l['affectation_cible_id']]);
                    if ($aff !== null) {
                        (new NotificationService(new NotificationsRepository($this->pdo, $this->entrepriseId)))
                            ->notifierMessage((string) $aff['chauffeur_id'], (string) $aff['id'], (string) $aff['date'], 'Point retiré : déjà visité par un autre chauffeur');
                    }
                } catch (\Throwable) {
                    // notification secondaire
                }
            }
            if ($l['affectation_source_id'] !== null) {
                // Le point reste bien dans la tournée d'origine : on annule la ligne « retire ».
                $pts = new PointsAffectationRepository($this->pdo, $this->entrepriseId);
                $pts->ajouter((string) $l['affectation_source_id'], (string) $l['lieu_id'], null, null, $pts->dansTypeBase((string) $l['affectation_source_id'], (string) $l['lieu_id']));
            }
        }
        if ($lignes !== []) {
            $this->pdo->prepare('UPDATE tournees SET points_revision = points_revision + 1 WHERE entreprise_id = ? AND id = ?')
                ->execute([$this->entrepriseId, $tourId]);
        }
    }

    /**
     * V1.6 — Livraison ou chargement tardif d'un arrêt déplacé : le chauffeur d'origine y est vraiment allé.
     * L'arrêt est recréé dans sa tournée avec son identifiant d'origine, puis le terrain gagne.
     * Renvoie vrai si l'arrêt existe de nouveau.
     */
    public function recreerArretDeplace(string $arretId, string $chauffeurId): bool
    {
        try {
            $l = $this->ligne(
                "SELECT pd.tournee_source_id, pd.lieu_id FROM points_deplacements pd
                 JOIN tournees t ON t.id = pd.tournee_source_id AND t.entreprise_id = pd.entreprise_id
                 WHERE pd.entreprise_id = ? AND pd.arret_source_id = ? AND pd.statut = 'applique' AND t.chauffeur_id = ? LIMIT 1",
                [$this->entrepriseId, $arretId, $chauffeurId]
            );
        } catch (\PDOException) {
            return false;
        }
        if ($l === null) {
            return false;
        }
        $tourneeId = (string) $l['tournee_source_id'];
        $arrets = new ArretsRepository($this->pdo, $this->entrepriseId);
        if ($arrets->find($tourneeId, $arretId) === null) {
            $max = $this->ligne('SELECT COALESCE(MAX(position), -1) AS m FROM arrets WHERE entreprise_id = ? AND tournee_id = ?', [$this->entrepriseId, $tourneeId]);
            $arrets->upsert($tourneeId, $arretId, (string) $l['lieu_id'], (int) ($max['m'] ?? -1) + 1);
        }
        $this->terrainGagne($tourneeId, $arretId);

        return true;
    }

    /** Notifie les deux chauffeurs après le commit (jamais bloquant). */
    public function notifier(array $resultat, int $nombre, ?string $nomPoint): void
    {
        try {
            $service = new NotificationService(new NotificationsRepository($this->pdo, $this->entrepriseId));
            $src = $resultat['source'] ?? null;
            $dst = $resultat['cible'] ?? null;
            $un = $nombre === 1 && $nomPoint !== null;
            if (is_array($src)) {
                $service->notifierMessage((string) $src['chauffeur_id'], (string) $src['id'], (string) $src['date'], $un ? "Point retiré : $nomPoint" : "$nombre points retirés");
            }
            if (is_array($dst)) {
                $service->notifierMessage((string) $dst['chauffeur_id'], (string) $dst['id'], (string) $dst['date'], $un ? "Point ajouté : $nomPoint" : "$nombre points ajoutés");
            }
        } catch (\Throwable) {
            // Une notification ne doit jamais annuler un déplacement déjà enregistré.
        }
    }

    /** @return array<string, mixed>|null */
    private function rejeu(string $operationId): ?array
    {
        $r = $this->ligne('SELECT COUNT(*) AS n FROM points_deplacements WHERE entreprise_id = ? AND id = ?', [$this->entrepriseId, $operationId]);
        if ((int) ($r['n'] ?? 0) === 0) {
            return null;
        }

        return ['deplaces' => (int) $r['n'], 'position_estimee' => true, 'avertissements' => ['Déplacement déjà appliqué.'], 'source' => null, 'cible' => null];
    }

    private function livraisonOuverte(string $arretId): bool
    {
        if (!$this->tableExiste('livraisons')) {
            return false;
        }

        return $this->ligne(
            "SELECT id FROM livraisons WHERE entreprise_id = ? AND arret_id = ? AND statut IN ('en_cours','verrouillee') LIMIT 1",
            [$this->entrepriseId, $arretId]
        ) !== null;
    }

    private function cagettesChargees(string $tourneeId, string $arretId): ?int
    {
        if (!$this->tableExiste('chargement_cagettes')) {
            return null;
        }
        $r = $this->ligne(
            'SELECT cc.nombre FROM chargement_cagettes cc JOIN chargements c ON c.id = cc.chargement_id AND c.entreprise_id = ?
             WHERE c.tournee_id = ? AND cc.arret_id = ?',
            [$this->entrepriseId, $tourneeId, $arretId]
        );

        return $r !== null ? (int) $r['nombre'] : null;
    }

    private function recalerPositions(string $tourneeId): void
    {
        $rows = $this->lignes('SELECT id FROM arrets WHERE entreprise_id = ? AND tournee_id = ? ORDER BY position ASC, cree_le ASC', [$this->entrepriseId, $tourneeId]);
        $maj = $this->pdo->prepare('UPDATE arrets SET position = ? WHERE entreprise_id = ? AND id = ?');
        foreach ($rows as $i => $r) {
            $maj->execute([$i, $this->entrepriseId, (string) $r['id']]);
        }
    }

    /** Position réelle d'insertion dans une tournée démarrée, depuis l'index parmi les arrêts restants. */
    private function positionReelleCible(string $tourneeId, ?int $indexParmiRestants): int
    {
        $restants = $this->lignes(
            "SELECT position FROM arrets WHERE entreprise_id = ? AND tournee_id = ? AND statut = 'prevu' AND arrivee_reelle IS NULL ORDER BY position ASC",
            [$this->entrepriseId, $tourneeId]
        );
        if ($indexParmiRestants !== null && isset($restants[$indexParmiRestants])) {
            return (int) $restants[$indexParmiRestants]['position'];
        }
        $max = $this->ligne('SELECT COALESCE(MAX(position), -1) AS m FROM arrets WHERE entreprise_id = ? AND tournee_id = ?', [$this->entrepriseId, $tourneeId]);

        return (int) ($max['m'] ?? -1) + 1;
    }

    /**
     * Index d'insertion (parmi les points restants de la cible) pour chaque lieu, null si indéterminé.
     *
     * @param list<string> $lieuIds
     * @return array<string, int|null>
     */
    private function positionsEstimees(array $lieuIds, array $affCible): array
    {
        $resultat = array_fill_keys($lieuIds, null);
        if ($this->routing === null) {
            return $resultat;
        }
        try {
            if ($affCible['demarree']) {
                $restants = $this->lignes(
                    "SELECT l.lat, l.lng FROM arrets a JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
                     WHERE a.entreprise_id = ? AND a.tournee_id = ? AND a.statut = 'prevu' AND a.arrivee_reelle IS NULL ORDER BY a.position",
                    [$this->entrepriseId, (string) $affCible['tournee']['id']]
                );
                $dernier = $this->ligne(
                    "SELECT l.lat, l.lng FROM arrets a JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
                     WHERE a.entreprise_id = ? AND a.tournee_id = ? AND a.statut IN ('fait','echec','saute') ORDER BY a.position DESC LIMIT 1",
                    [$this->entrepriseId, (string) $affCible['tournee']['id']]
                );
            } else {
                $restants = (new PointsAffectationRepository($this->pdo, $this->entrepriseId))->lieuxEffectifs([$affCible])[(string) $affCible['id']] ?? [];
                $dernier = null;
            }
            $pts = [];
            foreach ($restants as $r) {
                if ($r['lat'] === null || $r['lng'] === null) {
                    return $resultat;
                }
                $pts[] = ['lat' => (float) $r['lat'], 'lng' => (float) $r['lng']];
            }
            $depart = $dernier !== null && $dernier['lat'] !== null ? ['lat' => (float) $dernier['lat'], 'lng' => (float) $dernier['lng']] : null;
            $service = new InsertionPointService($this->routing);
            foreach ($lieuIds as $lieuId) {
                $l = $this->ligne('SELECT lat, lng FROM lieux WHERE entreprise_id = ? AND id = ?', [$this->entrepriseId, $lieuId]);
                if ($l === null || $l['lat'] === null || $l['lng'] === null) {
                    continue;
                }
                $nouveau = ['lat' => (float) $l['lat'], 'lng' => (float) $l['lng']];
                $idx = $service->meilleurIndex($depart, $pts, $nouveau);
                $resultat[$lieuId] = $idx;
                if ($idx !== null) {
                    array_splice($pts, $idx, 0, [$nouveau]);
                }
            }
        } catch (\Throwable) {
            return array_fill_keys($lieuIds, null);
        }

        return $resultat;
    }

    /** La préparation suit le point ; un point en échec garde la sienne dans la tournée d'origine (copie). */
    private function deplacerPreparation(string $lieuId, ?array $affSource, array $affCible, bool $copie): void
    {
        if ($affSource === null || $affSource['id'] === null || $affCible['id'] === null || !$this->tableExiste('preparations')) {
            return;
        }
        $prep = $this->ligne(
            'SELECT * FROM preparations WHERE entreprise_id = ? AND affectation_id = ? AND lieu_id = ? AND date = ? FOR UPDATE',
            [$this->entrepriseId, (string) $affSource['id'], $lieuId, (string) $affSource['date']]
        );
        if ($prep === null) {
            return;
        }
        $date = (string) $affCible['date'];
        if ($this->ligne(
            'SELECT id FROM preparations WHERE entreprise_id = ? AND affectation_id = ? AND lieu_id = ? AND date = ?',
            [$this->entrepriseId, (string) $affCible['id'], $lieuId, $date]
        ) !== null) {
            return; // La cible a déjà sa préparation : jamais écrasée.
        }
        $tourneeCible = $affCible['tournee']['id'] ?? null;
        if (!$copie) {
            $this->pdo->prepare('UPDATE preparations SET affectation_id = ?, tournee_id = ?, date = ? WHERE entreprise_id = ? AND id = ?')
                ->execute([(string) $affCible['id'], $tourneeCible, $date, $this->entrepriseId, (string) $prep['id']]);

            return;
        }
        $nouveau = Repository::uuid();
        $this->pdo->prepare(
            'INSERT INTO preparations (id, entreprise_id, tournee_id, affectation_id, lieu_id, date, statut, cagettes, prepare_par, prepare_le)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $nouveau, $this->entrepriseId, $tourneeCible, (string) $affCible['id'], $lieuId, $date,
            $prep['statut'], $prep['cagettes'], $prep['prepare_par'], $prep['prepare_le'],
        ]);
        if ($this->tableExiste('preparation_lignes')) {
            $lignesPrep = $this->lignes(
                'SELECT produit_id, code_barres, libelle, quantite, position FROM preparation_lignes WHERE preparation_id = ? ORDER BY position ASC',
                [(string) $prep['id']]
            );
            $insLigne = $this->pdo->prepare(
                'INSERT INTO preparation_lignes (id, preparation_id, produit_id, code_barres, libelle, quantite, position)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($lignesPrep as $lp) {
                $insLigne->execute([
                    Repository::uuid(),
                    $nouveau,
                    $lp['produit_id'],
                    $lp['code_barres'],
                    $lp['libelle'],
                    $lp['quantite'],
                    $lp['position'],
                ]);
            }
        }
    }

    /** Portée « toutes les semaines » : seulement entre deux tournées types permanentes non démarrées. */
    private function deplacerPourToujours(array $lieuIds, ?array $affSource, array $affCible, string $operationId, ?string $acteurId): array
    {
        if ($affSource === null || $affSource['demarree'] || $affCible['demarree']
            || !empty($affSource['tournee_type_ponctuelle']) || !empty($affCible['tournee_type_ponctuelle'])) {
            throw new DeplacementException('PORTEE_INTERDITE', 'Le déplacement pour toutes les semaines n’est possible qu’entre deux tournées permanentes non démarrées.', 422);
        }
        $rejeu = $this->rejeu($operationId);
        if ($rejeu !== null) {
            return $rejeu;
        }
        (new TourneesTypesRepository($this->pdo, $this->entrepriseId))->movePlaces((string) $affCible['tournee_type_id'], $lieuIds);
        // Trace le déplacement pour les affectations concernées afin qu'un départ avec une ancienne
        // liste locale n'aboutisse jamais à un doublon sur deux tournées.
        $ins = $this->pdo->prepare(
            "INSERT IGNORE INTO points_deplacements (id, entreprise_id, lieu_id, affectation_source_id, affectation_cible_id, statut, cree_par)
             VALUES (?, ?, ?, ?, ?, 'applique', ?)"
        );
        foreach ($lieuIds as $lieuId) {
            $this->deplacerPreparation($lieuId, $affSource, $affCible, false);
            $ins->execute([$operationId, $this->entrepriseId, $lieuId, $affSource['id'], $affCible['id'], $acteurId]);
        }
        CacheStatistiques::invalider($this->entrepriseId);

        return [
            'deplaces' => count($lieuIds),
            'position_estimee' => false,
            'avertissements' => ['Le point est déplacé dans la tournée type, pour toutes les semaines.'],
            'source' => $affSource,
            'cible' => $affCible,
        ];
    }
}
