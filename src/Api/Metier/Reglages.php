<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;

/**
 * API métier — réglages de l’entreprise.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ---------------------------------------------------------------- réglages ---

$router->register('settings.company.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();

    $clesDepot = ['depot_label', 'depot_lat', 'depot_lng'];
    $nbDepotPresents = 0;
    foreach ($clesDepot as $champ) {
        if (array_key_exists($champ, $payload)) {
            $nbDepotPresents++;
        }
    }
    if ($nbDepotPresents > 0 && $nbDepotPresents < 3) {
        Response::error('VALIDATION', 'Adresse du dépôt incomplète', 422);
    }

    $reglages = [];
    foreach (['depot_label', 'heure_depart_habituelle'] as $champ) {
        if (array_key_exists($champ, $payload)) {
            $reglages[$champ] = is_string($payload[$champ]) && $payload[$champ] !== '' ? $payload[$champ] : null;
        }
    }
    foreach (['depot_lat', 'depot_lng'] as $champ) {
        if (array_key_exists($champ, $payload)) {
            $reglages[$champ] = is_numeric($payload[$champ]) ? (float) $payload[$champ] : null;
        }
    }
    if ($nbDepotPresents === 3) {
        $labelOk = $reglages['depot_label'] !== null;
        $latOk = $reglages['depot_lat'] !== null;
        $lngOk = $reglages['depot_lng'] !== null;
        $tousRemplis = $labelOk && $latOk && $lngOk;
        $tousNuls = !$labelOk && !$latOk && !$lngOk;
        if (!$tousRemplis && !$tousNuls) {
            Response::error('VALIDATION', 'Adresse du dépôt incomplète', 422);
        }
    }
    foreach (['duree_magasin_min', 'duree_boutique_min'] as $champ) {
        if (isset($payload[$champ]) && is_numeric($payload[$champ])) {
            $reglages[$champ] = max(0, min(720, (int) $payload[$champ]));
        }
    }
    if (array_key_exists('retour_depot_defaut', $payload)) {
        $reglages['retour_depot_defaut'] = !empty($payload['retour_depot_defaut']);
    }

    $repo = new EntreprisesRepository(Database::get(Config::all()), (string) $session['entreprise_id']);
    $repo->saveSettings($reglages);
    $entreprise = $repo->find();

    Response::success([
        'saved' => true,
        'reglages' => [
            'depotLabel' => $entreprise['depot_label'] ?? null,
            'depotLat' => ($entreprise['depot_lat'] ?? null) !== null ? (float) $entreprise['depot_lat'] : null,
            'depotLng' => ($entreprise['depot_lng'] ?? null) !== null ? (float) $entreprise['depot_lng'] : null,
            'retourDepotDefaut' => (bool) ($entreprise['retour_depot_defaut'] ?? false),
            'dureeMagasinMin' => (int) ($entreprise['duree_magasin_min'] ?? 20),
            'dureeBoutiqueMin' => (int) ($entreprise['duree_boutique_min'] ?? 10),
            'heureDepartHabituelle' => $entreprise['heure_depart_habituelle'] ?? null,
        ],
    ]);
});
