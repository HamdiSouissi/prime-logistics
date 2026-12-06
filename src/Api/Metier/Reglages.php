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
    foreach (['duree_magasin_min', 'duree_boutique_min'] as $champ) {
        if (isset($payload[$champ]) && is_numeric($payload[$champ])) {
            $reglages[$champ] = max(0, min(720, (int) $payload[$champ]));
        }
    }
    if (array_key_exists('retour_depot_defaut', $payload)) {
        $reglages['retour_depot_defaut'] = !empty($payload['retour_depot_defaut']);
    }
    (new EntreprisesRepository(Database::get(Config::all()), (string) $session['entreprise_id']))
        ->saveSettings($reglages);
    Response::success(['saved' => true]);
});
