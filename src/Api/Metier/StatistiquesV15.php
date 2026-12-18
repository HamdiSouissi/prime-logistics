<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Services\Statistiques\Apercu;
use PrimeLogistics\Services\Statistiques\CacheStatistiques;
use PrimeLogistics\Services\Statistiques\Chauffeurs;
use PrimeLogistics\Services\Statistiques\Filtres;
use PrimeLogistics\Services\Statistiques\Magasins;
use PrimeLogistics\Services\Statistiques\Produits;
use PrimeLogistics\Services\Statistiques\Recommandations;
use PrimeLogistics\Services\Statistiques\Tournees;

/**
 * API métier — page Statistiques V1.5 (lecture seule, admin et dispatcher via Roles).
 * Chaque action reçoit { periode: '7j'|'30j'|'3m'|'annee', tournee_id?, chauffeur_id? } ; l'entreprise vient de la session.
 */
$statsSection = static function (string $action, callable $fabrique) use ($router, $sessionOuRefusee, $pdoDeSession): void {
    $router->register($action, static function (Request $request) use ($action, $fabrique, $sessionOuRefusee, $pdoDeSession): void {
        $session = $sessionOuRefusee();
        $filtres = Filtres::depuis((string) $session['entreprise_id'], $request->json());
        // Perf : agrégats gardés 5 minutes (invalidés par toute fin de tournée, livraison ou import).
        $cache = new CacheStatistiques(CacheStatistiques::dossierParDefaut());
        $stats = $cache->lire($action, $filtres);
        if ($stats === null) {
            $stats = $fabrique($pdoDeSession($session), $filtres);
            $cache->ecrire($action, $filtres, $stats);
        }
        Response::success(['stats' => $stats]);
    });
};

$statsSection('stats.apercu', static fn (PDO $pdo, Filtres $f): array => (new Apercu($pdo))->calculer($f));
$statsSection('stats.tournees', static fn (PDO $pdo, Filtres $f): array => (new Tournees($pdo))->calculer($f));
$statsSection('stats.chauffeurs', static fn (PDO $pdo, Filtres $f): array => (new Chauffeurs($pdo))->calculer($f));
$statsSection('stats.magasins', static fn (PDO $pdo, Filtres $f): array => (new Magasins($pdo))->calculer($f));
$statsSection('stats.produits', static fn (PDO $pdo, Filtres $f): array => (new Produits($pdo))->calculer($f));

$router->register('stats.recommandations', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $filtres = Filtres::depuis((string) $session['entreprise_id'], $request->json());
    // `ia` : seule la section Recommandations demande la rédaction par l'IA ; ailleurs on lit le cache.
    $ia = ($request->json()['ia'] ?? false) === true;
    Response::success(['stats' => (new Recommandations($pdoDeSession($session)))->calculer($filtres, (string) $session['utilisateur']['id'], $ia)]);
});

$router->register('stats.reco.ignorer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $cle = $request->json()['cle'] ?? null;
    if (!is_string($cle) || trim($cle) === '') {
        Response::error('INVALID_INPUT', 'Recommandation inconnue.', 422);
        return;
    }
    (new Recommandations($pdoDeSession($session)))->ignorer((string) $session['entreprise_id'], (string) $session['utilisateur']['id'], trim($cle));
    Response::success(['ok' => true]);
});
