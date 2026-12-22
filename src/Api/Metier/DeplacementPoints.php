<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Services\DeplacementException;
use PrimeLogistics\Services\DeplacementPointService;

/**
 * V1.6 — API métier : déplacement de points entre tournées (bureau) et relecture
 * des points d'une tournée en cours (téléphone du chauffeur). Inclus par src/Api/metier.php.
 */

$dateIso = static function (mixed $v): string {
    return is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) === 1 ? $v : date('Y-m-d');
};

$router->register('points.tournees_cibles', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $dateIso): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $service = new DeplacementPointService($pdo, (string) $session['entreprise_id']);
    try {
        $liste = $service->tourneesCibles($dateIso($payload['date'] ?? null));
    } catch (\PDOException) {
        // Migration 023 pas encore passée : la liste reste utilisable en lecture.
        $liste = [];
    }
    Response::success(['tournees' => $liste]);
});

$router->register('points.deplacer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $buildRouting): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $operationId = is_string($payload['operation_id'] ?? null) ? trim((string) $payload['operation_id']) : '';
    if (preg_match('/^[0-9a-fA-F-]{36}$/', $operationId) !== 1) {
        Response::error('INVALID_PAYLOAD', 'Identifiant d’opération invalide.', 400);
    }
    $lieuIds = [];
    foreach (is_array($payload['lieu_ids'] ?? null) ? $payload['lieu_ids'] : [] as $id) {
        if (is_string($id) && trim($id) !== '') {
            $lieuIds[] = trim($id);
        }
    }
    $lieuIds = array_values(array_unique($lieuIds));
    if ($lieuIds === [] || count($lieuIds) > 50) {
        Response::error('INVALID_PAYLOAD', 'Indiquez entre 1 et 50 points.', 400);
    }
    $source = is_array($payload['source'] ?? null) ? $payload['source'] : null;
    $cible = is_array($payload['cible'] ?? null) ? $payload['cible'] : null;
    if ($cible === null) {
        Response::error('INVALID_PAYLOAD', 'Indiquez la tournée d’arrivée.', 400);
    }
    $portee = ($payload['portee'] ?? 'jour') === 'toujours' ? 'toujours' : 'jour';
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $lieux = new LieuxRepository($pdo, $entrepriseId);
    $noms = [];
    foreach ($lieuIds as $lieuId) {
        $lieu = $lieux->find($lieuId);
        if ($lieu === null) {
            Response::error('PLACE_NOT_FOUND', 'Point introuvable.', 404);
        }
        if (!empty($lieu['archive'])) {
            Response::error('PLACE_ARCHIVED', 'Impossible de déplacer un point archivé.', 409);
        }
        $noms[$lieuId] = (string) $lieu['nom'];
    }
    $routing = null;
    try {
        $routing = $buildRouting()['osrm'];
    } catch (\Throwable) {
        $routing = null;
    }
    $service = new DeplacementPointService($pdo, $entrepriseId, $routing);
    try {
        $resultat = $service->deplacer($operationId, $lieuIds, $source, $cible, $portee, (string) $session['utilisateur']['id']);
    } catch (DeplacementException $e) {
        Response::error($e->codeApi, $e->getMessage(), $e->http);
    } catch (\PDOException $e) {
        $sqlState = (string) $e->getCode();
        $driverCode = (int) ($e->errorInfo[1] ?? 0);
        if (in_array($sqlState, ['42S02', '42S22'], true) || in_array($driverCode, [1146, 1054], true)) {
            Response::error('MIGRATION_REQUISE', 'Le déplacement de points nécessite la migration 023.', 503);
        }
        (new \PrimeLogistics\Support\Logger(dirname(__DIR__, 3) . '/storage/logs'))
            ->log('error', 'points.deplacer SQL : ' . $e->getMessage(), ['code' => $sqlState, 'driver' => $driverCode]);
        Response::error('DB_ERROR', 'Erreur lors du déplacement du point.', 500);
    }
    if (($resultat['source'] ?? null) !== null || ($resultat['cible'] ?? null) !== null) {
        $service->notifier($resultat, count($lieuIds), count($lieuIds) === 1 ? ($noms[$lieuIds[0]] ?? null) : null);
    }
    Response::success([
        'deplaces' => (int) $resultat['deplaces'],
        'position_estimee' => (bool) $resultat['position_estimee'],
        'replanification' => (bool) ($resultat['replanification'] ?? false),
        'avertissements' => $resultat['avertissements'],
    ]);
});

// Points d'une tournée en cours, relus par le téléphone du chauffeur (indépendant du GPS).
$router->register('tours.points', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $tourId = is_string($payload['tour_id'] ?? null) ? trim((string) $payload['tour_id']) : '';
    $revision = isset($payload['revision']) && is_numeric($payload['revision']) ? (int) $payload['revision'] : -1;
    if ($tourId === '') {
        Response::error('INVALID_PAYLOAD', 'Identifiant de tournée manquant.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $revisionSql = 'SELECT t.id, t.affectation_id, t.date, t.statut, t.fin_reelle, ' . 'COALESCE(t.points_revision, 0) AS rev FROM tournees t WHERE t.entreprise_id = ? AND t.id = ? AND t.chauffeur_id = ?';
    try {
        $stmt = $pdo->prepare($revisionSql);
        $stmt->execute([$entrepriseId, $tourId, (string) $session['utilisateur']['id']]);
    } catch (\PDOException) {
        // Colonne absente (migration 023 non passée) : rien à synchroniser.
        Response::success(['inchange' => true]);

        return;
    }
    $t = $stmt->fetch(\PDO::FETCH_ASSOC);
    if ($t === false) {
        Response::error('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    $rev = (int) $t['rev'];
    if ($revision === $rev) {
        Response::success(['inchange' => true]);

        return;
    }
    $st = $pdo->prepare(
        "SELECT a.id, a.lieu_id, a.statut, a.position, a.arrivee_reelle, a.fin_sur_place, a.motif_echec, a.note,
                l.id AS l_id, l.nom, l.numero, l.telephone, l.email, l.informations, l.adresse, l.lat, l.lng, l.type,
                l.favori, l.archive, l.enseigne, l.creneau_debut, l.creneau_fin, l.duree_apprise_min
         FROM arrets a JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.tournee_id = ? ORDER BY a.position ASC"
    );
    $st->execute([$entrepriseId, $tourId]);
    $arretsBruts = $st->fetchAll(\PDO::FETCH_ASSOC);
    // M10 : charge les préparations (BL + cagettes) des points de cette tournée, même forme que tours.today.
    $prepsParLieu = [];
    if ($arretsBruts !== [] && !empty($t['affectation_id'])) {
        try {
            $stPrep = $pdo->prepare(
                "SELECT p.id, p.lieu_id, p.cagettes, p.prepare_le, u.nom AS prepare_par
                 FROM preparations p
                 LEFT JOIN utilisateurs u ON u.id = p.prepare_par AND u.entreprise_id = p.entreprise_id
                 WHERE p.entreprise_id = ? AND p.affectation_id = ? AND p.date = ? AND p.statut = 'prepare'"
            );
            $stPrep->execute([$entrepriseId, (string) $t['affectation_id'], substr((string) $t['date'], 0, 10)]);
            $preps = $stPrep->fetchAll(\PDO::FETCH_ASSOC);
            if ($preps !== []) {
                $prepIds = array_map(static fn (array $p): string => (string) $p['id'], $preps);
                $mq = implode(', ', array_fill(0, count($prepIds), '?'));
                $lignesParPrep = [];
                $stPl = $pdo->prepare(
                    "SELECT preparation_id, produit_id, code_barres, libelle, quantite
                     FROM preparation_lignes WHERE preparation_id IN ($mq) ORDER BY position ASC"
                );
                $stPl->execute($prepIds);
                foreach ($stPl->fetchAll(\PDO::FETCH_ASSOC) as $pl) {
                    $lignesParPrep[(string) $pl['preparation_id']][] = [
                        'produit_id' => $pl['produit_id'],
                        'code_barres' => $pl['code_barres'],
                        'libelle' => (string) $pl['libelle'],
                        'quantite' => (int) $pl['quantite'],
                    ];
                }
                foreach ($preps as $p) {
                    $prepsParLieu[(string) $p['lieu_id']] = [
                        'lignes' => $lignesParPrep[(string) $p['id']] ?? [],
                        'cagettes' => $p['cagettes'] !== null ? (int) $p['cagettes'] : null,
                        'prepare_par' => $p['prepare_par'] !== null ? (string) $p['prepare_par'] : null,
                        'prepare_le' => $p['prepare_le'] !== null ? (string) $p['prepare_le'] : null,
                    ];
                }
            }
        } catch (\PDOException) {
            $prepsParLieu = [];
        }
    }
    $arrets = [];
    foreach ($arretsBruts as $a) {
        $lieu = $lieuPublic([
            'id' => $a['l_id'], 'nom' => $a['nom'], 'numero' => $a['numero'], 'telephone' => $a['telephone'], 'email' => $a['email'],
            'informations' => $a['informations'], 'adresse' => $a['adresse'], 'lat' => $a['lat'], 'lng' => $a['lng'], 'type' => $a['type'],
            'favori' => $a['favori'], 'archive' => $a['archive'], 'enseigne' => $a['enseigne'], 'creneau_debut' => $a['creneau_debut'],
            'creneau_fin' => $a['creneau_fin'], 'duree_apprise_min' => $a['duree_apprise_min'],
        ]);
        $arrets[] = [
            'id' => (string) $a['id'],
            'lieu_id' => (string) $a['lieu_id'],
            'statut' => (string) $a['statut'],
            'position' => (int) $a['position'],
            'arrivee_reelle' => $a['arrivee_reelle'],
            'fin_sur_place' => $a['fin_sur_place'],
            'motif_echec' => $a['motif_echec'],
            'note' => $a['note'],
            'lieu' => $lieu,
            'preparation' => $prepsParLieu[(string) $a['lieu_id']] ?? null,
        ];
    }
    $retires = [];
    try {
        $stRet = $pdo->prepare(
            "SELECT DISTINCT pd.arret_source_id
             FROM points_deplacements pd
             WHERE pd.entreprise_id = ? AND pd.tournee_source_id = ? AND pd.statut = 'applique'
               AND pd.arret_source_id IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM arrets a WHERE a.entreprise_id = pd.entreprise_id AND a.id = pd.arret_source_id)"
        );
        $stRet->execute([$entrepriseId, $tourId]);
        $retires = array_values(array_map('strval', $stRet->fetchAll(\PDO::FETCH_COLUMN)));
    } catch (\PDOException) {
        $retires = [];
    }
    Response::success(['revision' => $rev, 'arrets' => $arrets, 'retires' => $retires]);
});
