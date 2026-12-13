<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\PreparationsRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;

/**
 * V1.4 — API métier : préparation des tournées (rôle Préparateur, admin, dispatcher).
 *
 * Règle (13/12/2026) : toute tournée planifiée se prépare, y compris celle du jour, tant qu'elle
 * n'est pas démarrée. Les jours passés restent consultables en lecture seule ; le serveur refuse
 * alors l'enregistrement.
 */

/** Date du jour (fuseau de l'application), au format AAAA-MM-JJ. */
$preparationAujourdhui = static fn (): string => (new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d');

$router->register('preparation.semaine', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe, $plusJours, $preparationAujourdhui): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $payload = $request->json();
    $dateRaw = is_string($payload['date'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $payload['date']) === 1
        ? (string) $payload['date']
        : date('Y-m-d');
    $lundi = $lundiDe($dateRaw);

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $affectationsRepo = new AffectationsRepository($pdo, $entrepriseId);
    $rows = $affectationsRepo->semaine($lundi);

    $tourtypesRepo = new TourneesTypesRepository($pdo, $entrepriseId);
    $lieuxParTournee = $tourtypesRepo->lieuxParTournees(array_map(static fn (array $r): string => (string) $r['tournee_type_id'], $rows));

    $affIds = array_map(static fn (array $r): string => (string) $r['id'], $rows);
    $prepsMap = (new PreparationsRepository($pdo, $entrepriseId))->parAffectations($affIds);

    $tourneesReelles = [];
    if ($affIds !== []) {
        $marques = implode(', ', array_fill(0, count($affIds), '?'));
        $stmtT = $pdo->prepare(
            "SELECT id, affectation_id, depart_reel, statut
             FROM tournees
             WHERE entreprise_id = ? AND affectation_id IN ($marques)
             ORDER BY cree_le ASC"
        );
        $stmtT->execute([$entrepriseId, ...$affIds]);
        foreach ($stmtT->fetchAll(\PDO::FETCH_ASSOC) as $t) {
            $tourneesReelles[(string) $t['affectation_id']] = $t;
        }
    }

    $jours = [];
    for ($i = 0; $i < 7; $i++) {
        $jours[$plusJours($lundi, $i)] = [];
    }

    foreach ($rows as $row) {
        $date = (string) $row['date'];
        if (!array_key_exists($date, $jours)) {
            continue; // Lundi → dimanche
        }
        $affId = (string) $row['id'];
        $lieuxBruts = $lieuxParTournee[(string) $row['tournee_type_id']] ?? [];
        $lieuxOrdonnes = AffectationsRepository::appliquerOrdreChauffeur(
            $lieuxBruts,
            isset($row['ordre_chauffeur_json']) ? (string) $row['ordre_chauffeur_json'] : null
        );
        $tReelle = $tourneesReelles[$affId] ?? null;

        $points = [];
        foreach ($lieuxOrdonnes as $lieu) {
            $lid = (string) $lieu['id'];
            $prep = $prepsMap[$affId . '|' . $lid] ?? null;
            $points[] = [
                'lieu_id' => $lid,
                'numero' => isset($lieu['numero']) && $lieu['numero'] !== '' ? (string) $lieu['numero'] : null,
                'nom' => (string) $lieu['nom'],
                'type' => (string) $lieu['type'],
                'lat' => isset($lieu['lat']) ? (float) $lieu['lat'] : null,
                'lng' => isset($lieu['lng']) ? (float) $lieu['lng'] : null,
                'statut' => $prep !== null ? 'prepare' : 'a_preparer',
                'prepare_par' => $prep['prepare_par'] ?? null,
                'prepare_le' => $prep['prepare_le'] ?? null,
            ];
        }

        $jours[$date][] = [
            'cle' => $affId,
            'nom' => (string) $row['tournee_type_nom'],
            'couleur' => null,
            'chauffeur_nom' => (string) $row['chauffeur_nom'],
            'depart' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut_tournee' => $tReelle !== null ? (string) $tReelle['statut'] : (string) $row['statut'],
            'demarree' => $tReelle !== null && $tReelle['depart_reel'] !== null,
            'preparable' => $date >= $preparationAujourdhui() && !($tReelle !== null && $tReelle['depart_reel'] !== null),
            'points' => $points,
        ];
    }

    $resultatJours = [];
    foreach ($jours as $date => $tourneesJour) {
        usort($tourneesJour, static function (array $a, array $b): int {
            $da = $a['depart'] ?? '99:99';
            $db = $b['depart'] ?? '99:99';
            if ($da !== $db) {
                return strcmp($da, $db);
            }

            return strnatcasecmp($a['nom'], $b['nom']);
        });
        $resultatJours[] = [
            'date' => $date,
            'preparable' => $date >= $preparationAujourdhui(),
            'tournees' => $tourneesJour,
        ];
    }

    Response::success(['lundi' => $lundi, 'jours' => $resultatJours]);
});

$router->register('preparation.point', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $preparationAujourdhui): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $payload = $request->json();
    $cle = is_string($payload['cle'] ?? null) ? trim((string) $payload['cle']) : '';
    $lieuId = is_string($payload['lieu_id'] ?? null) ? trim((string) $payload['lieu_id']) : '';
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';

    if ($cle === '' || $lieuId === '' || preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
        Response::error('INVALID_PREPARATION', 'Paramètres de préparation invalides.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $aff = (new AffectationsRepository($pdo, $entrepriseId))->find($cle);
    if ($aff === null) {
        Response::error('AFFECTATION_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    $lieu = (new LieuxRepository($pdo, $entrepriseId))->find($lieuId);
    if ($lieu === null) {
        Response::error('PLACE_NOT_FOUND', 'Point introuvable.', 404);
    }

    $lieuxBruts = (new TourneesTypesRepository($pdo, $entrepriseId))->lieuxParTournees([(string) $aff['tournee_type_id']])[(string) $aff['tournee_type_id']] ?? [];
    $lieuxOrdonnes = AffectationsRepository::appliquerOrdreChauffeur(
        $lieuxBruts,
        isset($aff['ordre_chauffeur_json']) ? (string) $aff['ordre_chauffeur_json'] : null
    );
    $position = 1;
    foreach ($lieuxOrdonnes as $idx => $l) {
        if ((string) $l['id'] === $lieuId) {
            $position = $idx + 1;
            break;
        }
    }

    $stmtT = $pdo->prepare(
        'SELECT id, depart_reel FROM tournees WHERE entreprise_id = ? AND affectation_id = ? ORDER BY cree_le DESC LIMIT 1'
    );
    $stmtT->execute([$entrepriseId, $cle]);
    $tReelle = $stmtT->fetch(\PDO::FETCH_ASSOC);
    $demarree = $tReelle !== false && $tReelle['depart_reel'] !== null;
    $jourFerme = $date < $preparationAujourdhui();
    $verrouillee = $demarree || $jourFerme;

    $prepRepo = new PreparationsRepository($pdo, $entrepriseId);
    $prepRow = $prepRepo->trouverPourAffectationLieuDate($cle, $lieuId, $date);
    $preparation = null;
    if ($prepRow !== null) {
        $preparation = [
            'statut' => (string) $prepRow['statut'],
            'cagettes' => $prepRow['cagettes'] !== null ? (int) $prepRow['cagettes'] : null,
            'prepare_par' => $prepRow['prepare_par_nom'] !== null ? (string) $prepRow['prepare_par_nom'] : null,
            'prepare_le' => $prepRow['prepare_le'] !== null ? (string) $prepRow['prepare_le'] : null,
            'lignes' => array_map(static fn (array $l): array => [
                'produit_id' => $l['produit_id'],
                'code_barres' => $l['code_barres'],
                'libelle' => (string) $l['libelle'],
                'quantite' => (int) $l['quantite'],
            ], $prepRepo->lignesDe((string) $prepRow['id'])),
        ];
    }

    $derniereRow = $prepRepo->derniereAvantDate($lieuId, $date);
    $derniere = null;
    if ($derniereRow !== null) {
        $derniere = [
            'date' => (string) $derniereRow['date'],
            'lignes' => array_map(static fn (array $l): array => [
                'produit_id' => $l['produit_id'],
                'code_barres' => $l['code_barres'],
                'libelle' => (string) $l['libelle'],
                'quantite' => (int) $l['quantite'],
            ], $prepRepo->lignesDe((string) $derniereRow['id'])),
        ];
    }

    Response::success([
        'point' => [
            'id' => (string) $lieu['id'],
            'numero' => isset($lieu['numero']) && $lieu['numero'] !== '' ? (string) $lieu['numero'] : null,
            'nom' => (string) $lieu['nom'],
            'adresse' => $lieu['adresse'],
            'type' => (string) $lieu['type'],
        ],
        'tournee' => [
            'nom' => (string) $aff['tournee_type_nom'],
            'position' => $position,
            'total' => count($lieuxOrdonnes),
        ],
        'preparation' => $preparation,
        'derniere' => $derniere,
        'verrouillee' => $verrouillee,
        // 'demarree' : tournée partie ; 'jour' : jour passé (consultation seule).
        'motif_verrou' => $demarree ? 'demarree' : ($jourFerme ? 'jour' : null),
    ]);
});

$router->register('preparation.point.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $preparationAujourdhui): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $payload = $request->json();
    $cle = is_string($payload['cle'] ?? null) ? trim((string) $payload['cle']) : '';
    $lieuId = is_string($payload['lieu_id'] ?? null) ? trim((string) $payload['lieu_id']) : '';
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';

    if ($cle === '' || $lieuId === '' || preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
        Response::error('INVALID_PREPARATION', 'Paramètres de préparation invalides.', 400);
    }

    if ($date < $preparationAujourdhui()) {
        Response::error('JOUR_NON_PREPARABLE', 'Les tournées des jours passés ne peuvent plus être préparées.', 409);
    }

    $rawLignes = $payload['lignes'] ?? null;
    if (!is_array($rawLignes) || count($rawLignes) < 1 || count($rawLignes) > 200) {
        Response::error('INVALID_LINES', 'Le BL doit contenir entre 1 et 200 lignes.', 400);
    }
    $lignes = [];
    foreach ($rawLignes as $raw) {
        if (!is_array($raw)) {
            Response::error('INVALID_LINES', 'Ligne de BL invalide.', 400);
        }
        $libelle = is_string($raw['libelle'] ?? null) ? mb_substr(trim((string) $raw['libelle']), 0, 160) : '';
        $qte = isset($raw['quantite']) && is_numeric($raw['quantite']) ? (int) $raw['quantite'] : 0;
        if ($libelle === '' || $qte < 1 || $qte > 999) {
            Response::error('INVALID_LINES', 'Chaque ligne doit avoir un libellé et une quantité entre 1 et 999.', 400);
        }
        $pid = is_string($raw['produit_id'] ?? null) && preg_match('/^[0-9a-f-]{36}$/i', trim((string) $raw['produit_id'])) === 1
            ? strtolower(trim((string) $raw['produit_id']))
            : null;
        $code = is_string($raw['code_barres'] ?? null) && trim((string) $raw['code_barres']) !== ''
            ? mb_substr(preg_replace('/\s+/', '', trim((string) $raw['code_barres'])), 0, 32)
            : null;
        $lignes[] = [
            'produit_id' => $pid,
            'code_barres' => $code,
            'libelle' => $libelle,
            'quantite' => $qte,
        ];
    }

    $cagettes = null;
    if (array_key_exists('cagettes', $payload) && $payload['cagettes'] !== null && $payload['cagettes'] !== '') {
        if (!is_numeric($payload['cagettes']) || (int) $payload['cagettes'] < 0 || (int) $payload['cagettes'] > 65535) {
            Response::error('INVALID_CAGETTES', 'Nombre de cagettes invalide.', 400);
        }
        $cagettes = (int) $payload['cagettes'];
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $affSave = (new AffectationsRepository($pdo, $entrepriseId))->find($cle);
    if ($affSave === null) {
        Response::error('AFFECTATION_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if (isset($affSave['date']) && substr((string) $affSave['date'], 0, 10) !== $date) {
        Response::error('INVALID_PREPARATION', 'La date ne correspond pas à cette tournée.', 400);
    }
    if ((new LieuxRepository($pdo, $entrepriseId))->find($lieuId) === null) {
        Response::error('PLACE_NOT_FOUND', 'Point introuvable.', 404);
    }

    $stmtT = $pdo->prepare(
        'SELECT id, depart_reel FROM tournees WHERE entreprise_id = ? AND affectation_id = ? ORDER BY cree_le DESC LIMIT 1'
    );
    $stmtT->execute([$entrepriseId, $cle]);
    $tReelle = $stmtT->fetch(\PDO::FETCH_ASSOC);
    if ($tReelle !== false && $tReelle['depart_reel'] !== null) {
        Response::error('TOURNEE_DEMARREE', 'Tournée déjà démarrée : préparation verrouillée.', 409);
    }
    $tourneeId = $tReelle !== false ? (string) $tReelle['id'] : null;

    $id = (new PreparationsRepository($pdo, $entrepriseId))->enregistrer(
        $cle,
        $tourneeId,
        $lieuId,
        $date,
        $cagettes,
        (string) $session['utilisateur']['id'],
        $lignes
    );

    Response::success([
        'id' => $id,
        'statut' => 'prepare',
        'prepare_par' => (string) $session['utilisateur']['nom'],
    ]);
});
