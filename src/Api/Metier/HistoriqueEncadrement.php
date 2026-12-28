<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\Limites;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\HistoriqueRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Services\EcartTournee;
use PrimeLogistics\Services\StatutTourneeService;
use PrimeLogistics\Services\SuppressionHistoriqueService;

/**
 * V1.3.x — Page Historique de l'encadrement (admin, dispatcher).
 * - historique.tournees : liste filtrée, triée, paginée + totaux (et export complet) ;
 * - historique.detail : une tournée (arrêts, pauses, tracé) ou une affectation non faite.
 * Rôles : Roles::ACTIONS (ENCADREMENT). Toutes les requêtes sont limitées à l'entreprise.
 */

$historiquePeriode = static function (array $payload): array {
    $fuseau = new DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'));
    $aujourdhui = (new DateTimeImmutable('now', $fuseau))->setTime(0, 0);
    $valide = static fn (mixed $d): ?string => is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) === 1 ? $d : null;
    $periode = is_string($payload['periode'] ?? null) ? (string) $payload['periode'] : '7j';
    [$du, $au] = match ($periode) {
        'aujourdhui' => [$aujourdhui, $aujourdhui],
        '30j' => [$aujourdhui->modify('-29 days'), $aujourdhui],
        'mois' => [$aujourdhui->modify('first day of this month'), $aujourdhui],
        'perso' => [
            ($d = $valide($payload['du'] ?? null)) !== null ? new DateTimeImmutable($d, $fuseau) : $aujourdhui->modify('-6 days'),
            ($a = $valide($payload['au'] ?? null)) !== null ? new DateTimeImmutable($a, $fuseau) : $aujourdhui,
        ],
        default => [$aujourdhui->modify('-6 days'), $aujourdhui],
    };
    if ($du > $au) {
        [$du, $au] = [$au, $du];
    }
    // Garde-fou : une période d'un an au plus.
    if ($du < $au->modify('-366 days')) {
        $du = $au->modify('-366 days');
    }

    return [$du->format('Y-m-d'), $au->format('Y-m-d')];
};

$router->register('historique.tournees', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $historiquePeriode): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    [$du, $au] = $historiquePeriode($payload);
    // V1.7 : profondeur d'historique du forfait.
    $plancher = Limites::plancherHistorique($session['forfaitLigne'] ?? []);
    if ($plancher !== null && $du < $plancher) {
        $du = $plancher;
    }
    $chaine = static fn (mixed $v): ?string => is_string($v) && trim($v) !== '' ? trim($v) : null;
    $tourneeType = $chaine($payload['tournee_type_id'] ?? null);
    $statut = $chaine($payload['statut'] ?? null) ?? 'toutes';
    $filtres = [
        'du' => $du,
        'au' => $au,
        'chauffeur_id' => $chaine($payload['chauffeur_id'] ?? null),
        'tournee_type_id' => $tourneeType === 'ponctuelles' ? null : $tourneeType,
        'ponctuelles' => $tourneeType === 'ponctuelles',
        'rouvertes' => $statut === 'rouvertes',
        'recherche' => $chaine($payload['recherche'] ?? null),
    ];
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    // Filet de sécurité (V1.3.x) : clôture les tournées des jours précédents restées
    // ouvertes avant d'afficher l'historique (pas de cron). Idempotent.
    (new StatutTourneeService($pdo, $entrepriseId))->cloturerPassees(StatutTourneeService::aujourdhuiParis());
    $repo = new HistoriqueRepository($pdo, $entrepriseId);
    $maintenant = time();

    $lignes = [];
    if ($statut !== 'non_faites') {
        $tournees = $repo->tournees($filtres);
        $ids = array_map(static fn (array $t): string => (string) $t['id'], $tournees);
        $compteurs = $repo->compteurs($ids);
        $pauses = $repo->pauses($ids);
        foreach ($tournees as $t) {
            $id = (string) $t['id'];
            $c = $compteurs[$id] ?? [];
            // Statut unique : lu depuis tournees.statut (seule source de vérité) ;
            // fin_reelle / depart_reel restent en repli pour les tournées écrites
            // avant la migration 017. « incomplete » = terminée avec des points non réglés.
            $statutTournee = (string) ($t['statut'] ?? '');
            $terminee = $statutTournee === 'terminee' || $t['fin_reelle'] !== null;
            $incomplete = $terminee && (int) ($t['incomplete'] ?? 0) === 1;
            $etat = $incomplete
                ? 'incomplete'
                : ($terminee ? 'terminee' : ($statutTournee === 'en_cours' || $t['depart_reel'] !== null ? 'en_cours' : 'pas_partie'));
            if ($statut === 'terminees' && !$terminee) {
                continue;
            }
            if ($statut === 'en_cours' && $etat !== 'en_cours') {
                continue;
            }
            $pause = $pauses[$id] ?? ['terminees_s' => 0, 'en_cours' => null];
            $livres = (int) ($c['fait'] ?? 0);
            $echecs = (int) ($c['echec'] ?? 0);
            $restants = (int) ($c['saute'] ?? 0) + (int) ($c['prevu'] ?? 0);
            $dureeTotale = null;
            if ($t['depart_reel'] !== null) {
                $fin = $terminee ? (int) strtotime((string) $t['fin_reelle']) : $maintenant;
                $dureeTotale = max(0, $fin - (int) strtotime((string) $t['depart_reel']));
            }
            $reference = EcartTournee::referenceFin($t, $pause['terminees_s']);
            $lignes[] = [
                'type' => 'tournee',
                'id' => $id,
                'date' => (string) $t['date'],
                'statut' => $etat,
                'rouverte' => $t['rouverte_le'] !== null,
                'chauffeur' => ['id' => $t['chauffeur_id'], 'nom' => $t['chauffeur_nom']],
                'tournee' => [
                    'id' => $t['tournee_type_id'],
                    'nom' => (string) $t['tournee_type_nom'],
                    'couleur' => isset($t['tournee_type_couleur']) && is_string($t['tournee_type_couleur']) && $t['tournee_type_couleur'] !== '' ? (string) $t['tournee_type_couleur'] : null,
                    'ponctuelle' => !empty($t['ponctuelle']),
                ],
                'depart_prevu' => $t['depart_prevu'] !== null ? substr((string) $t['depart_prevu'], 0, 5) : null,
                'depart_reel' => $t['depart_reel'],
                'fin_prevue' => $reference !== null ? date('Y-m-d H:i:s', $reference) : null,
                'fin_reelle' => $t['fin_reelle'],
                'duree_s' => $dureeTotale,
                'distance_m' => $t['distance_m'] !== null ? (int) $t['distance_m'] : ($t['distance_prevue_m'] !== null ? (int) $t['distance_prevue_m'] : null),
                'livres' => $livres,
                'echecs' => $echecs,
                'non_visites' => $terminee ? $restants : 0,
                'restants' => $terminee ? 0 : $restants,
                'total' => $livres + $echecs + $restants,
                'ecart_min' => EcartTournee::minutes($t, $pause['terminees_s'], $pause['en_cours'], $maintenant),
            ];
        }
    }
    if (in_array($statut, ['toutes', 'non_faites'], true)) {
        foreach ($repo->nonFaites($filtres) as $a) {
            $lignes[] = [
                'type' => 'affectation',
                'id' => (string) $a['id'],
                'date' => (string) $a['date'],
                'statut' => 'non_faite',
                'rouverte' => false,
                'chauffeur' => ['id' => $a['chauffeur_id'], 'nom' => $a['chauffeur_nom']],
                'tournee' => [
                    'id' => (string) $a['tournee_type_id'],
                    'nom' => (string) $a['tournee_type_nom'],
                    'couleur' => isset($a['tournee_type_couleur']) && is_string($a['tournee_type_couleur']) && $a['tournee_type_couleur'] !== '' ? (string) $a['tournee_type_couleur'] : null,
                    'ponctuelle' => !empty($a['ponctuelle']),
                ],
                'depart_prevu' => $a['depart_prevu'] !== null ? substr((string) $a['depart_prevu'], 0, 5) : null,
                'depart_reel' => null,
                'fin_prevue' => null,
                'fin_reelle' => null,
                'duree_s' => null,
                'distance_m' => null,
                'livres' => 0,
                'echecs' => 0,
                'non_visites' => (int) $a['points'],
                'restants' => 0,
                'total' => (int) $a['points'],
                'ecart_min' => null,
            ];
        }
    }

    // Tri (côté serveur, sur tout le résultat filtré), puis totaux et pagination.
    $tri = $chaine($payload['tri'] ?? null) ?? 'date';
    $sens = ($chaine($payload['sens'] ?? null) ?? 'desc') === 'asc' ? 1 : -1;
    $cle = static function (array $l) use ($tri): mixed {
        return match ($tri) {
            'tournee' => mb_strtolower((string) $l['tournee']['nom']),
            'chauffeur' => mb_strtolower((string) ($l['chauffeur']['nom'] ?? '')),
            'duree' => $l['duree_s'] ?? -1,
            'livres' => $l['total'] > 0 ? $l['livres'] / $l['total'] : -1,
            'ecart' => $l['ecart_min'] ?? -100000,
            'distance' => $l['distance_m'] ?? -1,
            default => $l['date'] . ' ' . ($l['depart_reel'] ?? ($l['depart_prevu'] ?? '')),
        };
    };
    usort($lignes, static fn (array $a, array $b): int => $sens * ($cle($a) <=> $cle($b)));

    $realisees = array_values(array_filter($lignes, static fn (array $l): bool => $l['type'] === 'tournee'));
    $totalArrets = array_sum(array_column($realisees, 'total'));
    $durees = array_values(array_filter(array_column(array_filter($realisees, static fn (array $l): bool => $l['statut'] === 'terminee'), 'duree_s'), static fn ($d): bool => $d !== null));
    $ecarts = array_values(array_filter(array_column($realisees, 'ecart_min'), static fn ($e): bool => $e !== null));
    $totaux = [
        'tournees' => count($realisees),
        'non_faites' => count($lignes) - count($realisees),
        'arrets' => $totalArrets,
        'livres' => array_sum(array_column($realisees, 'livres')),
        'echecs' => array_sum(array_column($realisees, 'echecs')),
        'taux_livres' => $totalArrets > 0 ? round(100 * array_sum(array_column($realisees, 'livres')) / $totalArrets) : null,
        'duree_moyenne_s' => $durees !== [] ? (int) round(array_sum($durees) / count($durees)) : null,
        'ecart_moyen_min' => $ecarts !== [] ? (int) round(array_sum($ecarts) / count($ecarts)) : null,
        'distance_m' => array_sum(array_map(static fn (array $l): int => (int) ($l['distance_m'] ?? 0), $realisees)),
    ];

    $export = !empty($payload['export']);
    $limite = $export ? 5000 : max(10, min(200, (int) ($payload['limite'] ?? 50)));
    $decalage = $export ? 0 : max(0, (int) ($payload['decalage'] ?? 0));
    $page = array_slice($lignes, $decalage, $limite);

    // Export « avec le détail des arrêts » : arrêts des tournées de la page, en une requête.
    if ($export && !empty($payload['avec_arrets'])) {
        $idsPage = array_values(array_map(static fn (array $l): string => $l['id'], array_filter($page, static fn (array $l): bool => $l['type'] === 'tournee')));
        $parTournee = [];
        foreach ((new ArretsRepository($pdo, $entrepriseId))->pourExport($idsPage) as $arret) {
            $parTournee[(string) $arret['tournee_id']][] = [
                'ordre' => (int) $arret['position'] + 1,
                'nom' => $arret['nom'],
                'adresse' => $arret['adresse'],
                'statut' => (string) $arret['statut'],
                'arrivee_prevue' => $arret['arrivee_prevue'],
                'arrivee_reelle' => $arret['arrivee_reelle'],
                'fin_sur_place' => $arret['fin_sur_place'],
                'motif_echec' => $arret['motif_echec'],
                'note' => $arret['note'],
            ];
        }
        foreach ($page as &$ligne) {
            if ($ligne['type'] === 'tournee') {
                $ligne['arrets'] = $parTournee[$ligne['id']] ?? [];
            }
        }
        unset($ligne);
    }

    Response::success([
        'du' => $du,
        'au' => $au,
        'total' => count($lignes),
        'decalage' => $decalage,
        'lignes' => $page,
        'totaux' => $totaux,
    ] + (!empty($payload['listes']) ? ['listes' => $repo->listesFiltres()] : []));
});

$router->register('historique.detail', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
    $type = ($payload['type'] ?? 'tournee') === 'affectation' ? 'affectation' : 'tournee';
    if ($id === '') {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $repo = new HistoriqueRepository($pdo, $entrepriseId);

    if ($type === 'affectation') {
        $a = $repo->affectationNonFaite($id);
        $plancher = Limites::plancherHistorique($session['forfaitLigne'] ?? []);
        if ($a === null || ($plancher !== null && (string) $a['date'] < $plancher)) {
            Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
        }
        Response::success(['detail' => [
            'type' => 'affectation',
            'id' => (string) $a['id'],
            'date' => (string) $a['date'],
            'statut' => (string) $a['statut'],
            'chauffeur' => ['id' => $a['chauffeur_id'], 'nom' => $a['chauffeur_nom']],
            'tournee' => [
                'id' => (string) $a['tournee_type_id'],
                'nom' => (string) $a['tournee_type_nom'],
                'couleur' => isset($a['tournee_type_couleur']) && is_string($a['tournee_type_couleur']) && $a['tournee_type_couleur'] !== '' ? (string) $a['tournee_type_couleur'] : null,
                'ponctuelle' => !empty($a['ponctuelle']),
            ],
            'depart_prevu' => $a['depart_prevu'] !== null ? substr((string) $a['depart_prevu'], 0, 5) : null,
            'arrets' => array_map(static fn (array $l): array => [
                'ordre' => (int) $l['position'] + 1,
                'lieu_id' => (string) $l['id'],
                'nom' => (string) $l['nom'],
                'adresse' => $l['adresse'],
                'lat' => $l['lat'] !== null ? (float) $l['lat'] : null,
                'lng' => $l['lng'] !== null ? (float) $l['lng'] : null,
                'statut' => 'non_visite',
            ], $a['lieux']),
            'pauses' => [],
            'plan' => null,
        ]]);
    }

    $t = $repo->tournee($id);
    $plancher = Limites::plancherHistorique($session['forfaitLigne'] ?? []);
    if ($t === null || ($plancher !== null && (string) $t['date'] < $plancher)) {
        Response::error('NOT_FOUND', 'Tournée introuvable.', 404);
    }
    $pausesBrutes = (new PausesRepository($pdo, $entrepriseId))->pourTournees([$id]);
    $pausesInfo = $repo->pauses([$id])[$id] ?? ['terminees_s' => 0, 'en_cours' => null];
    $arrets = (new ArretsRepository($pdo, $entrepriseId))->pourExport([$id]);
    $plan = (new EvenementsRepository($pdo, $entrepriseId))->plansParTournees([$id])[$id] ?? null;
    // Statut unique : lu depuis tournees.statut (repli fin_reelle avant migration 017).
    $statutTournee = (string) ($t['statut'] ?? '');
    $terminee = $statutTournee === 'terminee' || $t['fin_reelle'] !== null;
    $incomplete = $terminee && (int) ($t['incomplete'] ?? 0) === 1;
    $statuts = ['fait' => 'livre', 'echec' => 'echec', 'saute' => 'non_visite', 'prevu' => $terminee ? 'non_visite' : 'a_venir'];
    // Ordre réel de passage : arrivées réelles d'abord (chronologie), puis le reste dans l'ordre prévu.
    usort($arrets, static function (array $a, array $b): int {
        $ta = $a['arrivee_reelle'] ?? null;
        $tb = $b['arrivee_reelle'] ?? null;
        if ($ta !== null && $tb !== null) {
            return strcmp((string) $ta, (string) $tb);
        }
        if ($ta !== null || $tb !== null) {
            return $ta !== null ? -1 : 1;
        }
        return (int) $a['position'] <=> (int) $b['position'];
    });
    $reference = EcartTournee::referenceFin($t, $pausesInfo['terminees_s']);
    $livraisonsParArret = (new LivraisonsRepository($pdo, $entrepriseId))
        ->statutsParArrets(array_map(static fn (array $a): string => (string) $a['arret_id'], $arrets));
    Response::success(['detail' => [
        'type' => 'tournee',
        'id' => $id,
        'date' => (string) $t['date'],
        'statut' => $incomplete ? 'incomplete' : ($terminee ? 'terminee' : ($statutTournee === 'en_cours' || $t['depart_reel'] !== null ? 'en_cours' : 'pas_partie')),
        'rouverte_le' => $t['rouverte_le'] ?? null,
        'rouverte_par' => $t['rouverte_par_nom'] ?? null,
        'chauffeur' => ['id' => $t['chauffeur_id'], 'nom' => $t['chauffeur_nom']],
        'tournee' => [
            'id' => $t['tournee_type_id'],
            'nom' => (string) $t['tournee_type_nom_calc'],
            'couleur' => isset($t['tournee_type_couleur']) && is_string($t['tournee_type_couleur']) && $t['tournee_type_couleur'] !== '' ? (string) $t['tournee_type_couleur'] : null,
            'ponctuelle' => !empty($t['ponctuelle']),
        ],
        'depart_prevu' => $t['depart_prevu_calc'] !== null ? substr((string) $t['depart_prevu_calc'], 0, 5) : null,
        'depart_reel' => $t['depart_reel'],
        'fin_prevue' => $reference !== null ? date('Y-m-d H:i:s', $reference) : null,
        'fin_reelle' => $t['fin_reelle'],
        'distance_m' => $t['distance_m'] !== null ? (int) $t['distance_m'] : null,
        'conduite_s' => $t['conduite_s'] !== null ? (int) $t['conduite_s'] : null,
        'sur_place_s' => $t['sur_place_s'] !== null ? (int) $t['sur_place_s'] : null,
        'pauses_s' => (int) $t['pauses_s'],
        'ecart_min' => EcartTournee::minutes($t, $pausesInfo['terminees_s'], $pausesInfo['en_cours']),
        'arrets' => array_map(static function (array $a) use ($statuts, $livraisonsParArret): array {
            $duree = ($a['arrivee_reelle'] !== null && $a['fin_sur_place'] !== null)
                ? max(0, (int) strtotime((string) $a['fin_sur_place']) - (int) strtotime((string) $a['arrivee_reelle']))
                : null;
            $aid = (string) $a['arret_id'];
            return [
                'id' => $aid,
                'lieu_id' => $a['lieu_id'] !== null ? (string) $a['lieu_id'] : null,
                'ordre_prevu' => (int) $a['position'] + 1,
                'numero' => $a['numero'] ?? null,
                'type' => $a['type'] ?? 'magasin',
                'nom' => (string) $a['nom'],
                'adresse' => $a['adresse'],
                'lat' => $a['lat'] !== null ? (float) $a['lat'] : null,
                'lng' => $a['lng'] !== null ? (float) $a['lng'] : null,
                'supprime' => $a['lieu_id'] === null,
                'statut' => $statuts[(string) $a['statut']] ?? 'a_venir',
                'arrivee_prevue' => $a['arrivee_prevue'],
                'arrivee_reelle' => $a['arrivee_reelle'],
                'fin_sur_place' => $a['fin_sur_place'],
                'duree_sur_place_s' => $duree,
                'motif_echec' => $a['motif_echec'],
                'note' => $a['note'],
                'livraison' => $livraisonsParArret[$aid] ?? null,
            ];
        }, $arrets),
        'pauses' => array_map(static fn (array $p): array => [
            'debut' => $p['debut'],
            'fin' => $p['fin'],
            'duree_s' => $p['duree_s'] !== null ? (int) $p['duree_s'] : null,
        ], $pausesBrutes),
        'plan' => $plan,
    ]]);
});

$router->register('historique.supprimer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $elements = $payload['elements'] ?? null;
    if (!is_array($elements) || $elements === [] || count($elements) > 200) {
        Response::error('INVALID_ELEMENTS', 'Sélection invalide.', 422);
    }
    $propres = [];
    foreach ($elements as $element) {
        $type = is_array($element) && is_string($element['type'] ?? null) ? $element['type'] : '';
        $id = is_array($element) && is_string($element['id'] ?? null) ? trim($element['id']) : '';
        if (($type !== 'tournee' && $type !== 'affectation') || $id === '') {
            Response::error('INVALID_ELEMENTS', 'Sélection invalide.', 422);
        }
        $propres[] = ['type' => $type, 'id' => $id];
    }
    $pdo = $pdoDeSession($session);
    $resultat = (new SuppressionHistoriqueService($pdo, (string) $session['entreprise_id']))->supprimer($propres);
    if (count($propres) === 1 && $resultat['protegees'] > 0 && $resultat['supprimees'] === 0) {
        Response::error('PREUVES_PRESENTES', 'Cette tournée contient des livraisons signées : elle ne peut pas être supprimée.', 409);
    }

    Response::success($resultat);
});
