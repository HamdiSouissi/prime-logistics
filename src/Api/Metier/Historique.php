<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\Limites;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\StatutTourneeService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;

/**
 * API métier — historique des tournées.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ------------------------------------------------------------ historique ---

/**
 * Construit une ligne d'historique (tournée + ses arrêts) au format attendu par
 * le client — partagée par `history.list` et `history.detail` (une seule forme,
 * aucune duplication). `chauffeur_nom` peut manquer (requête sans JOIN) : repli null.
 *
 * @param list<array<string, mixed>> $arrets arrêts de la tournée (ArretsRepository::pourExport)
 * @return array<string, mixed>
 */
function ligneTourneeHistorique(array $row, array $arrets, array $livraisonsParArret = []): array
{
    $statuts = ['prevu' => 'pending', 'fait' => 'done', 'echec' => 'failed', 'saute' => 'skipped'];
    $stops = [];
    foreach ($arrets as $arret) {
        $aid = (string) $arret['arret_id'];
        $stops[] = [
            'id' => $aid,
            // La position en base commence à 0 ; le numéro affiché d'un arrêt commence à 1.
            'order' => (int) $arret['position'] + 1,
            'numero' => $arret['numero'] ?? null,
            'nom' => $arret['nom'],
            'label' => $arret['adresse'],
            'type' => $arret['type'],
            'enseigne' => $arret['enseigne'],
            'livraison' => $livraisonsParArret[$aid] ?? null,
            'window' => $arret['creneau_debut'] || $arret['creneau_fin']
                ? ['start' => $arret['creneau_debut'], 'end' => $arret['creneau_fin']]
                : null,
            'etaAt' => $arret['arrivee_prevue'],
            'arrivedAt' => $arret['arrivee_reelle'],
            'doneAt' => $arret['fin_sur_place'],
            'failedAt' => $arret['statut'] === 'echec' ? $arret['fin_sur_place'] : null,
            'status' => $statuts[(string) $arret['statut']] ?? 'pending',
            'failReason' => $arret['motif_echec'],
            'lat' => $arret['lat'] !== null ? (float) $arret['lat'] : null,
            'lng' => $arret['lng'] !== null ? (float) $arret['lng'] : null,
            'telephone' => $arret['telephone'],
            'email' => $arret['email'],
            'informations' => $arret['informations'],
            'placeId' => $arret['lieu_id'] !== null ? (string) $arret['lieu_id'] : null,
        ];
    }

    return [
        'id' => (string) $row['id'],
        'date' => (string) $row['date'],
        // Statut unique : lu depuis tournees.statut (seule source de vérité).
        'statut' => (string) ($row['statut'] ?? 'planifiee'),
        'incomplete' => (int) ($row['incomplete'] ?? 0),
        'chauffeur_id' => $row['chauffeur_id'] !== null ? (string) $row['chauffeur_id'] : null,
        'chauffeur_nom' => $row['chauffeur_nom'] ?? null,
        'tournee_type_nom' => $row['tournee_type_nom'],
        'depart_reel' => $row['depart_reel'],
        'fin_reelle' => $row['fin_reelle'],
        'distance_m' => $row['distance_m'] !== null ? (int) $row['distance_m'] : null,
        'conduite_s' => $row['conduite_s'] !== null ? (int) $row['conduite_s'] : null,
        'sur_place_s' => $row['sur_place_s'] !== null ? (int) $row['sur_place_s'] : null,
        'pauses_s' => (int) $row['pauses_s'],
        'startedAt' => $row['depart_reel'],
        'endedAt' => $row['fin_reelle'],
        'tourTypeName' => $row['tournee_type_nom'],
        'stops' => $stops,
    ];
}

$router->register('history.list', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $role = (string) $session['utilisateur']['role'];
    $chauffeurId = is_string($payload['chauffeur_id'] ?? null) ? (string) $payload['chauffeur_id'] : null;
    if ($role === 'chauffeur') {
        $chauffeurId = (string) $session['utilisateur']['id']; // le chauffeur ne voit que les siennes
    }
    $depuis = is_string($payload['depuis'] ?? null) ? (string) $payload['depuis'] : null;
    $jusquA = is_string($payload['jusqu_a'] ?? null) ? (string) $payload['jusqu_a'] : null;
    // Période prédéfinie (dates calculées ici, fuseau Europe/Paris).
    $periode = is_string($payload['periode'] ?? null) ? (string) $payload['periode'] : null;
    if ($periode !== null && $depuis === null && $jusquA === null) {
        $aujourdhui = (new \DateTimeImmutable('now', new \DateTimeZone('Europe/Paris')))->setTime(0, 0, 0);
        [$depuis, $jusquA] = match ($periode) {
            'semaine' => [
                $aujourdhui->modify('monday this week')->format('Y-m-d'),
                $aujourdhui->modify('sunday this week')->format('Y-m-d'),
            ],
            'mois' => [
                $aujourdhui->modify('first day of this month')->format('Y-m-d'),
                $aujourdhui->modify('last day of this month')->format('Y-m-d'),
            ],
            'mois_dernier' => [
                $aujourdhui->modify('first day of last month')->format('Y-m-d'),
                $aujourdhui->modify('last day of last month')->format('Y-m-d'),
            ],
            default => [null, null],
        };
    }
    // V1.7 : profondeur d'historique du forfait.
    $plancher = Limites::plancherHistorique($session['forfaitLigne'] ?? []);
    if ($plancher !== null && ($depuis === null || $depuis < $plancher)) {
        $depuis = $plancher;
    }
    $limite = isset($payload['limite']) && is_numeric($payload['limite'])
        ? max(1, min(500, (int) $payload['limite']))
        : 200;
    // Filet de sécurité (V1.3.x) : l'historique chauffeur clôture les tournées des
    // jours précédents restées ouvertes (pas de cron). Idempotent.
    (new StatutTourneeService($pdoDeSession($session), (string) $session['entreprise_id']))
        ->cloturerPassees(StatutTourneeService::aujourdhuiParis());
    $tournees = new TourneesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $rows = $chauffeurId !== null
        ? $tournees->parChauffeur($chauffeurId, $depuis, $jusquA, $limite)
        : $tournees->toutes($depuis, $jusquA, $limite);
    // Arrêts et lieux des tournées : colonnes de l'export (V1.1.2).
    $arretsParTournee = [];
    $ids = array_map(static fn (array $row): string => (string) $row['id'], $rows);
    $tousArrets = [];
    foreach ((new ArretsRepository($pdoDeSession($session), (string) $session['entreprise_id']))->pourExport($ids) as $arret) {
        $arretsParTournee[(string) $arret['tournee_id']][] = $arret;
        $tousArrets[] = (string) $arret['arret_id'];
    }
    $livraisonsParArret = (new LivraisonsRepository($pdoDeSession($session), (string) $session['entreprise_id']))
        ->statutsParArrets($tousArrets);
    $list = [];
    foreach ($rows as $row) {
        $list[] = ligneTourneeHistorique($row, $arretsParTournee[(string) $row['id']] ?? [], $livraisonsParArret);
    }
    Response::success(['tours' => $list]);
});

// V1.3.x : détail d'une tournée par identifiant — lecture seule (onglet Tournée et
// Historique du chauffeur ; la page Historique de l'encadrement utilise `historique.detail`).
// Droits vérifiés côté serveur : un chauffeur n'ouvre que SES tournées.
$router->register('history.detail', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
    if ($id === '' || preg_match('/^[0-9a-f-]{36}$/i', $id) !== 1) {
        Response::error('INVALID_ID', 'Identifiant de tournée invalide.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $row = (new TourneesRepository($pdo, $entrepriseId))->find($id);
    $plancher = Limites::plancherHistorique($session['forfaitLigne'] ?? []);
    if ($row === null || ($plancher !== null && (string) $row['date'] < $plancher)) {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }
    // Un chauffeur ne voit que ses propres tournées (contrôle serveur obligatoire).
    if ((string) $session['utilisateur']['role'] === 'chauffeur'
        && (string) ($row['chauffeur_id'] ?? '') !== (string) $session['utilisateur']['id']) {
        Response::error('FORBIDDEN', 'Vous ne pouvez consulter que vos propres tournées.', 403);
    }
    $arrets = (new ArretsRepository($pdo, $entrepriseId))->pourExport([$id]);
    $livraisonsParArret = (new LivraisonsRepository($pdo, $entrepriseId))
        ->statutsParArrets(array_map(static fn (array $a): string => (string) $a['arret_id'], $arrets));
    Response::success(['tour' => ligneTourneeHistorique($row, $arrets, $livraisonsParArret)]);
});
