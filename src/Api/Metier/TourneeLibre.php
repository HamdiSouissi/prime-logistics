<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\ConflitHoraireService;
use PrimeLogistics\Services\NotificationService;
use PrimeLogistics\Services\OrdreTourneeService;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Support\Logger;

/**
 * API métier — tournées libres (ponctuelles) : création, réutilisation, renommage, suppression.
 * Rôles : admin et dispatcher uniquement (Roles::ACTIONS).
 */

$nettoyerNomLibre = static function (mixed $brut, bool $obligatoire): ?string {
    if (!is_string($brut)) {
        if ($obligatoire) {
            Response::error('INVALID_NAME', 'Le nom doit faire entre 1 et 60 caractères.', 400);
        }

        return null;
    }
    $propre = trim((string) preg_replace('/[\r\n\t\x00-\x1F\x7F]+/', ' ', $brut));
    if ($propre === '') {
        if ($obligatoire) {
            Response::error('INVALID_NAME', 'Le nom doit faire entre 1 et 60 caractères.', 400);
        }

        return null;
    }
    $len = mb_strlen($propre, 'UTF-8');
    if ($len < 1 || $len > 60) {
        Response::error('INVALID_NAME', 'Le nom doit faire entre 1 et 60 caractères.', 400);
    }

    return $propre;
};

$validerPointsActifs = static function (array $rawIds, \PDO $pdo, string $entrepriseId): array {
    $pointsById = [];
    foreach ((new LieuxRepository($pdo, $entrepriseId))->list() as $lieu) {
        $pointsById[(string) $lieu['id']] = $lieu;
    }

    $pointIds = [];
    $vus = [];
    foreach ($rawIds as $rawPid) {
        $pid = is_string($rawPid) ? trim((string) $rawPid) : '';
        if ($pid === '' || isset($vus[$pid])) {
            continue;
        }
        if (!isset($pointsById[$pid])) {
            Response::error('POINT_NOT_FOUND', 'Un des points sélectionnés est introuvable.', 404);
        }
        if (!empty($pointsById[$pid]['archive'])) {
            Response::error('PLACE_ARCHIVED', 'Un point archivé ne peut pas être inclus dans une répartition.', 409);
        }
        $vus[$pid] = true;
        $pointIds[] = $pid;
    }

    return $pointIds;
};

$validerBaseTourneeLibre = static function (array $payload, \PDO $pdo, string $entrepriseId): array {
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
        Response::error('INVALID_DATE', 'Date invalide (AAAA-MM-JJ attendu).', 400);
    }
    $dt = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    if ($dt === false || $dt->format('Y-m-d') !== $date) {
        Response::error('INVALID_DATE', 'Date invalide.', 400);
    }
    if ($date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible d’affecter une journée passée.', 400);
    }

    $heureDepart = is_string($payload['heure_depart'] ?? null) ? trim((string) $payload['heure_depart']) : '';
    if (preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $heureDepart) !== 1) {
        Response::error('INVALID_REPARTITION', 'Heure de départ invalide.', 400);
    }

    $chauffeurId = is_string($payload['chauffeur_id'] ?? null) ? trim((string) $payload['chauffeur_id']) : '';
    $chauffeurValide = false;
    foreach ((new UtilisateursRepository($pdo, $entrepriseId))->listActifs() as $u) {
        if ((string) $u['id'] === $chauffeurId && (string) ($u['role'] ?? '') === 'chauffeur') {
            $chauffeurValide = true;
            break;
        }
    }
    if ($chauffeurId === '' || !$chauffeurValide) {
        Response::error('CHAUFFEUR_NOT_FOUND', 'Un chauffeur sélectionné est introuvable ou inactif.', 404);
    }

    return [$date, $dt->format('d/m'), $heureDepart, $chauffeurId];
};

$formaterAffectationLibre = static function (array $row): array {
    return [
        'id' => (string) $row['id'],
        'date' => (string) $row['date'],
        'tourtype_id' => (string) $row['tournee_type_id'],
        'tourtype_nom' => (string) $row['tournee_type_nom'],
        'chauffeur_id' => (string) $row['chauffeur_id'],
        'chauffeur_nom' => (string) $row['chauffeur_nom'],
        'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
        'statut' => (string) $row['statut'],
        'ordre_modifie_par_chauffeur' => !empty($row['ordre_modifie_par_chauffeur']),
    ];
};

$enregistrerTourneeLibre = static function (
    \PDO $pdo,
    string $entrepriseId,
    string $date,
    string $jjmm,
    string $heureDepart,
    string $chauffeurId,
    array $pointIds,
    ?string $nomPersonnalise = null
) use ($formaterAffectationLibre): array {
    $nom = $nomPersonnalise !== null && $nomPersonnalise !== '' ? $nomPersonnalise : 'Tournée libre ' . $jjmm;
    $tourtypesRepo = new TourneesTypesRepository($pdo, $entrepriseId);
    $affectationsRepo = new AffectationsRepository($pdo, $entrepriseId);

    $pdo->beginTransaction();
    try {
        $tourTypeId = Repository::uuid();
        $tourtypesRepo->create($tourTypeId, $nom, true);
        $tourtypesRepo->replaceLieux(
            $tourTypeId,
            array_map(static fn (string $pid): array => ['id' => $pid, 'archive' => false], $pointIds)
        );
        $affectationId = $affectationsRepo->creerLibre($date, $tourTypeId, $chauffeurId, $heureDepart);
        $pdo->commit();
    } catch (\Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    try {
        $affectationsRepo->reinitialiserConflitsIgnores($date, $chauffeurId);
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'tourneelibre : échec réinitialisation conflits ignorés post-commit', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    try {
        (new NotificationService(new NotificationsRepository($pdo, $entrepriseId)))
            ->notifier($chauffeurId, 'planifiee', $affectationId, $date, $nom);
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'tourneelibre : échec notification post-commit', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    $row = null;
    try {
        $row = $affectationsRepo->find($affectationId);
        if ($row !== null) {
            return $formaterAffectationLibre($row);
        }
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'tourneelibre : échec relecture post-commit', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    return [
        'id' => $affectationId,
        'date' => $date,
        'tourtype_id' => $tourTypeId,
        'tourtype_nom' => $nom,
        'chauffeur_id' => $chauffeurId,
        'chauffeur_nom' => '',
        'depart_prevu' => $heureDepart,
        'statut' => 'prevue',
        'ordre_modifie_par_chauffeur' => false,
    ];
};

$optimiserPointsLibres = static function (\PDO $pdo, string $entrepriseId, array $pointIds) use ($buildRouting): array {
    if (count($pointIds) < 3) {
        return $pointIds;
    }

    $logger = new Logger(__DIR__ . '/../../../storage/logs');
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    if ($entreprise === null
        || !is_numeric($entreprise['depot_lat'] ?? null)
        || !is_numeric($entreprise['depot_lng'] ?? null)) {
        $logger->log('warning', 'tourneelibre : ordre non optimisé', [
            'raison' => 'depot_absent',
            'points' => count($pointIds),
        ]);

        return $pointIds;
    }
    $depot = [
        'lat' => (float) $entreprise['depot_lat'],
        'lng' => (float) $entreprise['depot_lng'],
    ];

    $lieuxParId = [];
    foreach ((new LieuxRepository($pdo, $entrepriseId))->list() as $lieu) {
        $lieuxParId[(string) $lieu['id']] = $lieu;
    }

    $points = [];
    foreach ($pointIds as $pid) {
        $lieu = $lieuxParId[$pid] ?? null;
        if ($lieu === null
            || !is_numeric($lieu['lat'] ?? null)
            || !is_numeric($lieu['lng'] ?? null)) {
            $logger->log('warning', 'tourneelibre : ordre non optimisé', [
                'raison' => 'coordonnees_invalides',
                'points' => count($pointIds),
            ]);

            return $pointIds;
        }
        $points[] = [
            'id' => $pid,
            'lat' => (float) $lieu['lat'],
            'lng' => (float) $lieu['lng'],
        ];
    }

    try {
        $routing = $buildRouting();
        $tsp = new TspSolver(
            (int) Config::get('optimizer.exact_max', 14),
            (int) Config::get('optimizer.two_opt_passes', 12),
            (int) Config::get('optimizer.multi_starts', 10),
            (int) Config::get('optimizer.time_budget_ms', 1500)
        );
        $service = new OrdreTourneeService($routing['osrm'], $tsp, (array) Config::get('optimizer', []));

        return $service->ordonner($depot, $points);
    } catch (\Throwable $error) {
        $logger->log('warning', 'tourneelibre : ordre non optimisé', [
            'raison' => get_class($error),
            'points' => count($pointIds),
        ]);

        return $pointIds;
    }
};

$router->register('tourneelibre.creer', static function (Request $request) use (
    $sessionOuRefusee,
    $pdoDeSession,
    $nettoyerNomLibre,
    $validerBaseTourneeLibre,
    $validerPointsActifs,
    $optimiserPointsLibres,
    $enregistrerTourneeLibre
): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $nomPersonnalise = $nettoyerNomLibre($payload['nom'] ?? null, false);
    [$date, $jjmm, $heureDepart, $chauffeurId] = $validerBaseTourneeLibre($payload, $pdo, $entrepriseId);

    $rawIds = is_array($payload['point_ids'] ?? null) ? array_values($payload['point_ids']) : [];
    $pointIds = $validerPointsActifs($rawIds, $pdo, $entrepriseId);

    if ($pointIds === [] || count($pointIds) > 50) {
        Response::error('INVALID_POINTS', 'Sélectionnez entre 1 et 50 points.', 400);
    }

    if (empty($payload['confirmer_conflit'])) {
        $verif = (new ConflitHoraireService($pdo))->verifier($entrepriseId, $date, $chauffeurId, $heureDepart, null, $pointIds);
        if ($verif['niveau'] === 'chevauchement') {
            Response::error('CONFLIT_HORAIRE', 'Conflit d’horaires détecté pour ce chauffeur.', 409, $verif);
        }
    }

    $pointIds = $optimiserPointsLibres($pdo, $entrepriseId, $pointIds);
    $affectation = $enregistrerTourneeLibre($pdo, $entrepriseId, $date, $jjmm, $heureDepart, $chauffeurId, $pointIds, $nomPersonnalise);
    Response::success(['affectation' => $affectation]);
});

$router->register('tourneelibre.reutiliser', static function (Request $request) use (
    $sessionOuRefusee,
    $pdoDeSession,
    $nettoyerNomLibre,
    $validerBaseTourneeLibre,
    $validerPointsActifs,
    $optimiserPointsLibres,
    $enregistrerTourneeLibre
): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $tourneeId = is_string($payload['tournee_id'] ?? null) ? trim((string) $payload['tournee_id']) : '';
    if ($tourneeId === '') {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $stmt = $pdo->prepare(
        'SELECT t.id, t.tournee_type_id, t.fin_reelle, tt.id AS tt_existe
         FROM tournees t
         LEFT JOIN tournees_types tt ON tt.id = t.tournee_type_id AND tt.entreprise_id = t.entreprise_id
         WHERE t.entreprise_id = ? AND t.id = ?'
    );
    $stmt->execute([$entrepriseId, $tourneeId]);
    $tournee = $stmt->fetch(\PDO::FETCH_ASSOC);
    if (!is_array($tournee)) {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if ($tournee['fin_reelle'] === null) {
        Response::error('TOUR_NOT_FINISHED', 'Seule une tournée terminée peut être réutilisée.', 409);
    }

    $nomPersonnalise = $nettoyerNomLibre($payload['nom'] ?? null, false);
    [$date, $jjmm, $heureDepart, $chauffeurId] = $validerBaseTourneeLibre($payload, $pdo, $entrepriseId);

    $ignores = 0;
    $pointsFournis = is_array($payload['point_ids'] ?? null);
    if ($pointsFournis) {
        $pointIds = $validerPointsActifs(array_values($payload['point_ids']), $pdo, $entrepriseId);
        if ($pointIds === [] || count($pointIds) > 50) {
            Response::error('INVALID_POINTS', 'Sélectionnez entre 1 et 50 points.', 400);
        }
    } else {
        if (!empty($tournee['tt_existe'])) {
            $ptsStmt = $pdo->prepare(
                'SELECT lieu_id FROM tournees_types_lieux WHERE tournee_type_id = ? ORDER BY position ASC'
            );
            $ptsStmt->execute([(string) $tournee['tt_existe']]);
        } else {
            $ptsStmt = $pdo->prepare(
                'SELECT lieu_id FROM arrets WHERE entreprise_id = ? AND tournee_id = ? ORDER BY position ASC'
            );
            $ptsStmt->execute([$entrepriseId, $tourneeId]);
        }
        $origineIds = $ptsStmt->fetchAll(\PDO::FETCH_COLUMN);

        $pointsActifs = [];
        foreach ((new LieuxRepository($pdo, $entrepriseId))->list() as $lieu) {
            if (empty($lieu['archive'])) {
                $pointsActifs[(string) $lieu['id']] = true;
            }
        }

        $pointIds = [];
        $vus = [];
        foreach ($origineIds as $rawId) {
            $pid = is_string($rawId) ? trim($rawId) : '';
            if ($pid === '' || !isset($pointsActifs[$pid])) {
                $ignores++;
                continue;
            }
            if (isset($vus[$pid])) {
                continue;
            }
            $vus[$pid] = true;
            $pointIds[] = $pid;
        }

        if ($pointIds === []) {
            Response::error('NO_POINTS_AVAILABLE', 'Aucun point de cette tournée n’est encore disponible.', 409);
        }
    }

    if (empty($payload['confirmer_conflit'])) {
        $verif = (new ConflitHoraireService($pdo))->verifier($entrepriseId, $date, $chauffeurId, $heureDepart, null, $pointIds);
        if ($verif['niveau'] === 'chevauchement') {
            Response::error('CONFLIT_HORAIRE', 'Conflit d’horaires détecté pour ce chauffeur.', 409, $verif);
        }
    }

    if ($pointsFournis) {
        $pointIds = $optimiserPointsLibres($pdo, $entrepriseId, $pointIds);
    }

    $affectation = $enregistrerTourneeLibre($pdo, $entrepriseId, $date, $jjmm, $heureDepart, $chauffeurId, $pointIds, $nomPersonnalise);
    Response::success(['affectation' => $affectation, 'ignores' => $ignores]);
});

$router->register('tourneelibre.renommer', static function (Request $request) use (
    $sessionOuRefusee,
    $pdoDeSession,
    $nettoyerNomLibre
): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $nom = $nettoyerNomLibre($payload['nom'] ?? null, true);

    $tourtypeId = is_string($payload['tourtype_id'] ?? null) ? trim((string) $payload['tourtype_id']) : '';
    $tourneeId = is_string($payload['tournee_id'] ?? null) ? trim((string) $payload['tournee_id']) : '';
    if ($tourtypeId === '' && $tourneeId === '') {
        Response::error('INVALID_TARGET', 'Indiquez la tournée libre à renommer.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $tourtypesRepo = new TourneesTypesRepository($pdo, $entrepriseId);

    if ($tourneeId !== '') {
        $stmt = $pdo->prepare(
            'SELECT t.id, t.tournee_type_id, tt.ponctuelle
             FROM tournees t
             LEFT JOIN tournees_types tt ON tt.id = t.tournee_type_id AND tt.entreprise_id = t.entreprise_id
             WHERE t.entreprise_id = ? AND t.id = ?'
        );
        $stmt->execute([$entrepriseId, $tourneeId]);
        $tournee = $stmt->fetch(\PDO::FETCH_ASSOC);
        if (!is_array($tournee)) {
            Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
        }
        $ttId = is_string($tournee['tournee_type_id'] ?? null) ? (string) $tournee['tournee_type_id'] : '';
        if ($ttId === '' || empty($tournee['ponctuelle'])) {
            Response::error('NOT_PONCTUELLE', 'Seule une tournée libre peut être renommée ici.', 409);
        }
        $pdo->prepare('UPDATE tournees SET tournee_type_nom = ? WHERE entreprise_id = ? AND id = ?')
            ->execute([$nom, $entrepriseId, $tourneeId]);
        $tourtypesRepo->rename($ttId, $nom);

        Response::success(['nom' => $nom, 'tournee_id' => $tourneeId, 'tourtype_id' => $ttId]);
    }

    $tt = $tourtypesRepo->find($tourtypeId);
    if ($tt === null) {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if (empty($tt['ponctuelle'])) {
        Response::error('NOT_PONCTUELLE', 'Seule une tournée libre peut être renommée ici.', 409);
    }
    $tourtypesRepo->rename($tourtypeId, $nom);

    Response::success(['nom' => $nom, 'tourtype_id' => $tourtypeId]);
});

$router->register('tourneelibre.supprimer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $tourneeId = is_string($payload['tournee_id'] ?? null) ? trim((string) $payload['tournee_id']) : '';
    if ($tourneeId === '') {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $stmt = $pdo->prepare(
        'SELECT t.id, t.tournee_type_id, t.fin_reelle, tt.ponctuelle
         FROM tournees t
         LEFT JOIN tournees_types tt ON tt.id = t.tournee_type_id AND tt.entreprise_id = t.entreprise_id
         WHERE t.entreprise_id = ? AND t.id = ?'
    );
    $stmt->execute([$entrepriseId, $tourneeId]);
    $tournee = $stmt->fetch(\PDO::FETCH_ASSOC);
    if (!is_array($tournee)) {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if ($tournee['fin_reelle'] === null || empty($tournee['ponctuelle'])) {
        Response::error('CANNOT_DELETE', 'Seule une tournée libre terminée peut être supprimée.', 409);
    }

    $tourneeTypeId = is_string($tournee['tournee_type_id'] ?? null) ? (string) $tournee['tournee_type_id'] : '';

    $pdo->beginTransaction();
    try {
        $pdo->prepare('DELETE FROM evenements WHERE entreprise_id = ? AND tournee_id = ?')
            ->execute([$entrepriseId, $tourneeId]);
        $pdo->prepare('DELETE FROM pauses WHERE entreprise_id = ? AND tournee_id = ?')
            ->execute([$entrepriseId, $tourneeId]);
        $pdo->prepare('DELETE FROM arrets WHERE entreprise_id = ? AND tournee_id = ?')
            ->execute([$entrepriseId, $tourneeId]);
        $pdo->prepare('DELETE FROM tournees WHERE entreprise_id = ? AND id = ?')
            ->execute([$entrepriseId, $tourneeId]);

        if ($tourneeTypeId !== '') {
            $affStmt = $pdo->prepare(
                'SELECT COUNT(*) FROM affectations WHERE entreprise_id = ? AND tournee_type_id = ?'
            );
            $affStmt->execute([$entrepriseId, $tourneeTypeId]);
            $tourStmt = $pdo->prepare(
                'SELECT COUNT(*) FROM tournees WHERE entreprise_id = ? AND tournee_type_id = ?'
            );
            $tourStmt->execute([$entrepriseId, $tourneeTypeId]);

            if ((int) $affStmt->fetchColumn() === 0 && (int) $tourStmt->fetchColumn() === 0) {
                $pdo->prepare('DELETE FROM tournees_types WHERE entreprise_id = ? AND id = ? AND ponctuelle = 1')
                    ->execute([$entrepriseId, $tourneeTypeId]);
            }
        }
        $pdo->commit();
    } catch (\Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    Response::success(['removed' => true]);
});
