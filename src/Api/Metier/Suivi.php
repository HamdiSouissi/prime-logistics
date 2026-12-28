<?php
declare(strict_types=1);

use PrimeLogistics\Services\Livraison\AttenteBureau;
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
use PrimeLogistics\Repositories\LivraisonsRepository;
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
 * API métier — suivi en direct (positions, live.today).
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ------------------------------------------------------- suivi en direct ---

$router->register('tours.position', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    // Tous rôles, mais UNIQUEMENT sur sa propre tournée, démarrée et non terminée
    // (RGPD : la position n'existe que pendant une tournée en cours).
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $tourId = is_string($payload['tourId'] ?? null) ? (string) $payload['tourId'] : '';
    $lat = Validator::latitude($payload['lat'] ?? null, 'Latitude');
    $lng = Validator::longitude($payload['lng'] ?? null, 'Longitude');
    $fuseau = new DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'));
    $versDateHeure = static function (mixed $iso) use ($fuseau): ?string {
        if (!is_string($iso) || trim($iso) === '') {
            return null;
        }
        try {
            return (new DateTimeImmutable($iso))->setTimezone($fuseau)->format('Y-m-d H:i:s');
        } catch (Throwable) {
            return null;
        }
    };
    $at = $versDateHeure($payload['at'] ?? '') ?? (new DateTimeImmutable('now', $fuseau))->format('Y-m-d H:i:s');
    $finPrevue = $versDateHeure($payload['fin_prevue'] ?? '');
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $tournees = new TourneesRepository($pdo, $entrepriseId);
    $tournee = $tournees->find($tourId);
    if ($tournee === null || (string) ($tournee['chauffeur_id'] ?? '') !== (string) $session['utilisateur']['id']) {
        Response::error('FORBIDDEN', 'Cette tournée n’est pas ouverte sur votre compte.', 403);
    }
    if ($tournee['depart_reel'] === null) {
        Response::error('TOUR_NOT_STARTED', 'La tournée n’a pas encore été démarrée.', 409);
    }
    if ($tournee['fin_reelle'] !== null) {
        Response::error('TOUR_FINISHED', 'La tournée est déjà terminée.', 409);
    }
    // Pas de rejeu : seule la position la plus récente est conservée (la dernière
    // seulement, sans historique — RGPD).
    if ($tournee['derniere_position_le'] !== null && $at <= (string) $tournee['derniere_position_le']) {
        Response::success(['kept' => true, 'at' => (string) $tournee['derniere_position_le']]);
    }
    $tournees->setStatut($tourId, ['derniere_lat' => $lat, 'derniere_lng' => $lng, 'derniere_position_le' => $at]
        + ($finPrevue !== null ? ['fin_prevue' => $finPrevue] : []));
    AttenteBureau::verifier($pdo, $entrepriseId, '');
    Response::success(['kept' => true, 'at' => $at]);
});

$router->register('live.today', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    // Admin et dispatcher seulement (le chauffeur est refusé par Roles).
    $session = $sessionOuRefusee();
    $fuseau = new DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'));
    $maintenant = new DateTimeImmutable('now', $fuseau);
    $date = $maintenant->format('Y-m-d');
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $tourneesRepo = new TourneesRepository($pdo, $entrepriseId);
    $arretsRepo = new ArretsRepository($pdo, $entrepriseId);
    $pausesRepo = new PausesRepository($pdo, $entrepriseId);
    $affectationsRepo = new AffectationsRepository($pdo, $entrepriseId);
    $evenementsRepo = new \PrimeLogistics\Repositories\EvenementsRepository($pdo, $entrepriseId);

    $initiales = static function (?string $nom): string {
        $mots = preg_split('/\s+/u', trim((string) $nom), -1, PREG_SPLIT_NO_EMPTY);
        if ($mots === false || $mots === []) {
            return '';
        }
        return mb_strtoupper(mb_substr((string) $mots[0], 0, 1)
            . (count($mots) > 1 ? mb_substr((string) $mots[count($mots) - 1], 0, 1) : ''));
    };
    $enSecondes = static fn (?string $dh): ?int => ($dh === null || $dh === '') ? null : strtotime((string) $dh);

    $tournees = $tourneesRepo->duJour($date);
    $affectations = $affectationsRepo->duJour($date);
    $ids = array_map(static fn (array $t): string => (string) $t['id'], $tournees);
    $compteurs = [];
    foreach ($arretsRepo->compteursParTournee($ids) as $ligne) {
        $compteurs[(string) $ligne['tournee_id']][(string) $ligne['statut']] = (int) $ligne['total'];
    }
    $pauses = [];
    foreach ($pausesRepo->pourTournees($ids) as $pause) {
        $pauses[(string) $pause['tournee_id']][] = $pause;
    }
    $arretsParTournee = [];
    $tousArretIds = [];
    foreach ($arretsRepo->pourExport($ids) as $arret) {
        $arretsParTournee[(string) $arret['tournee_id']][] = $arret;
        $tousArretIds[] = (string) $arret['arret_id'];
    }
    $livraisonsParArret = (new LivraisonsRepository($pdo, $entrepriseId))->statutsParArrets($tousArretIds);
    $plansParTournee = $evenementsRepo->plansParTournees($ids);
    $suiviPreuves = (new LivraisonsRepository($pdo, $entrepriseId))->ecartsEtAlertes($tousArretIds);

    $statutsArrets = ['fait' => 'livre', 'deja_fait' => 'livre',
        'echec_reussi' => 'echec', 'echec_echoue' => 'echec', 'echec' => 'echec',
        'saute' => 'saute', 'prevu' => 'a_venir'];
    // V1.7.0.1 : colis du jour, par point. V1.7.0.5 : total d'unités du jour pour la barre de menus collecte.
    $colisParLieu = [];
    $unitesJour = null;
    if (\PrimeLogistics\Repositories\UnitesRepository::tablePresente($pdo)) {
        $unitesListe = (new \PrimeLogistics\Repositories\UnitesRepository($pdo, $entrepriseId))->liste($date);
        $uEnlevees = 0;
        $uCollecteTotal = 0;
        foreach ($unitesListe as $u) {
            if (($u['sens'] ?? '') === 'collecte') {
                $uCollecteTotal++;
                if ((string) ($u['statut'] ?? '') === 'collecte') {
                    $uEnlevees++;
                }
            }
            if ($u['lieu_id'] !== null) {
                $colisParLieu[(string) $u['lieu_id']][] = ['code' => (string) $u['code'], 'statut' => (string) $u['statut']];
            }
        }
        $unitesJour = ['enlevees' => $uEnlevees, 'total' => $uCollecteTotal];
    }
    $construireTournee = static function (array $t) use ($compteurs, $pauses, $arretsParTournee, $plansParTournee, $statutsArrets, $initiales, $enSecondes, $maintenant, $colisParLieu, $suiviPreuves): array {
        $id = (string) $t['id'];
        // Statut unique : lu depuis tournees.statut (seule source de vérité) ;
        // le vocabulaire de sortie du suivi en direct est conservé.
        $statut = match ((string) ($t['statut'] ?? '')) {
            'terminee' => 'terminee',
            'en_cours' => 'en_cours',
            default => 'pas_partie',
        };
        $compte = $compteurs[$id] ?? [];
        $somme = static function (array $compte, array $statuts): int {
            $total = 0;
            foreach ($statuts as $statut) {
                $total += (int) ($compte[$statut] ?? 0);
            }
            return $total;
        };
        $livres = $somme($compte, ['fait', 'deja_fait']);
        $echecs = $somme($compte, ['echec_reussi', 'echec_echoue', 'echec']);
        $sautes = $somme($compte, ['saute']);
        $total = array_sum(array_map('intval', $compte));
        $pauseEnCours = null;
        $pausesTermineesS = 0;
        foreach ($pauses[$id] ?? [] as $pause) {
            if ($pause['fin'] === null) {
                $pauseEnCours = (string) $pause['debut'];
                continue;
            }
            $duree = (int) $pause['duree_s'];
            if ($duree <= 0) {
                $debut = $enSecondes((string) $pause['debut']);
                $fin = $enSecondes((string) $pause['fin']);
                $duree = ($debut !== null && $fin !== null) ? max(0, $fin - $debut) : 0;
            }
            $pausesTermineesS += $duree;
        }
        // Fin planifiée : départ réel + durée prévue + pauses terminées.
        $finPlanifiee = null;
        $base = $enSecondes($t['depart_reel'] !== null ? (string) $t['depart_reel'] : null);
        if ($base !== null && (int) ($t['duree_prevue_s'] ?? 0) > 0) {
            $finPlanifiee = date('Y-m-d H:i:s', $base + (int) $t['duree_prevue_s'] + $pausesTermineesS);
        }
        // Écart (min) : règle commune (EcartTournee) — > 0 = en retard, < 0 = en avance.
        $ecartMin = \PrimeLogistics\Services\EcartTournee::minutes($t, $pausesTermineesS, $pauseEnCours, $maintenant->getTimestamp());
        // Position : la dernière seulement, datée de moins de dix minutes.
        $position = null;
        if ($t['derniere_lat'] !== null && $t['derniere_lng'] !== null && $t['derniere_position_le'] !== null) {
            $le = $enSecondes((string) $t['derniere_position_le']);
            $ageS = $le === null ? null : (int) $maintenant->getTimestamp() - $le;
            if ($ageS !== null && $ageS >= 0 && $ageS <= 600) {
                $position = [
                    'lat' => (float) $t['derniere_lat'],
                    'lng' => (float) $t['derniere_lng'],
                    'le' => (string) $t['derniere_position_le'],
                    'age_s' => $ageS,
                ];
            }
        }
        $arrets = [];
        foreach ($arretsParTournee[$id] ?? [] as $arret) {
            $aid = (string) $arret['arret_id'];
            $arrets[] = [
                'id' => $aid,
                'lieu_id' => (string) ($arret['lieu_id'] ?? ''),
                'position' => (int) $arret['position'],
                'numero' => isset($arret['numero']) && $arret['numero'] !== '' ? (string) $arret['numero'] : null,
                'nom' => (string) $arret['nom'],
                'adresse' => (string) $arret['adresse'],
                'lat' => $arret['lat'] !== null ? (float) $arret['lat'] : null,
                'lng' => $arret['lng'] !== null ? (float) $arret['lng'] : null,
                'statut' => $statutsArrets[(string) $arret['statut']] ?? 'a_venir',
                'arrivee_prevue' => $arret['arrivee_prevue'],
                'arrivee_reelle' => $arret['arrivee_reelle'],
                'fin_sur_place' => $arret['fin_sur_place'],
                'motif_echec' => $arret['motif_echec'],
                'creneau_debut' => isset($arret['creneau_debut']) && $arret['creneau_debut'] !== null ? substr((string) $arret['creneau_debut'], 0, 5) : null,
                'creneau_fin' => isset($arret['creneau_fin']) && $arret['creneau_fin'] !== null ? substr((string) $arret['creneau_fin'], 0, 5) : null,
                'telephone' => isset($arret['telephone']) && $arret['telephone'] !== '' ? (string) $arret['telephone'] : null,
                'livraison' => $livraisonsParArret[$aid] ?? null,
                'colis' => $colisParLieu[(string) ($arret['lieu_id'] ?? '')] ?? [],
                'ecarts' => $suiviPreuves[$aid]['ecarts'] ?? [],
                'alertes_temperature' => $suiviPreuves[$aid]['alertes_temperature'] ?? [],
            ];
        }
        return [
            'id' => $id,
            'affectation_id' => $t['affectation_id'] !== null ? (string) $t['affectation_id'] : null,
            'statut' => $statut,
            'chauffeur' => [
                'id' => $t['chauffeur_id'] !== null ? (string) $t['chauffeur_id'] : null,
                'nom' => $t['chauffeur_nom'] !== null ? (string) $t['chauffeur_nom'] : null,
                'initiales' => $initiales($t['chauffeur_nom']),
                'telephone' => $t['chauffeur_telephone'] !== null ? (string) $t['chauffeur_telephone'] : null,
            ],
            'tournee_type' => [
                'id' => $t['tournee_type_id'] !== null ? (string) $t['tournee_type_id'] : null,
                'nom' => (string) $t['nom_affiche'],
                'couleur' => isset($t['tournee_type_couleur']) && is_string($t['tournee_type_couleur']) && $t['tournee_type_couleur'] !== '' ? (string) $t['tournee_type_couleur'] : null,
            ],
            'depart_prevu' => $t['depart_prevu'],
            'depart_reel' => $t['depart_reel'],
            'fin_reelle' => $t['fin_reelle'],
            'en_pause' => $pauseEnCours !== null,
            'pause_depuis' => $pauseEnCours,
            'compteurs' => ['total' => $total, 'livres' => $livres, 'echecs' => $echecs, 'sautes' => $sautes],
            'fin_prevue' => $t['fin_prevue'],
            'fin_planifiee' => $finPlanifiee,
            'ecart_min' => $ecartMin,
            'position' => $position,
            'plan' => $plansParTournee[$id] ?? null,
            'arrets' => $arrets,
            'ecarts_total' => array_sum(array_map(static fn (array $a): int => count($a['ecarts']), $arrets)),
            'alertes_total' => array_sum(array_map(static fn (array $a): int => count($a['alertes_temperature']), $arrets)),
        ];
    };

    $liste = [];
    $affectationsDejaLiees = [];
    $couplesDejaLies = [];
    foreach ($tournees as $t) {
        if ($t['affectation_id'] !== null) {
            $affectationsDejaLiees[(string) $t['affectation_id']] = true;
        }
        if ($t['tournee_type_id'] !== null && $t['chauffeur_id'] !== null) {
            $couplesDejaLies[(string) $t['tournee_type_id'] . '|' . (string) $t['chauffeur_id']] = true;
        }
        $liste[] = $construireTournee($t);
    }
    // Affectations du jour pas encore démarrées (aucune tournée rattachée).
    // V1.6 : on renvoie leurs points réels (déplacements du jour compris) pour pouvoir les déplacer.
    $nonDemarrees = array_values(array_filter($affectations, static function (array $a) use ($affectationsDejaLiees, $couplesDejaLies): bool {
        return !isset($affectationsDejaLiees[(string) $a['id']])
            && !isset($couplesDejaLies[(string) $a['tournee_type_id'] . '|' . (string) $a['chauffeur_id']]);
    }));
    $lieuxNonDemarrees = $nonDemarrees !== []
        ? (new \PrimeLogistics\Repositories\PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs($nonDemarrees)
        : [];
    foreach ($affectations as $affectation) {
        $couple = (string) $affectation['tournee_type_id'] . '|' . (string) $affectation['chauffeur_id'];
        if (isset($affectationsDejaLiees[(string) $affectation['id']]) || isset($couplesDejaLies[$couple])) {
            continue;
        }
        $pointsAVenir = [];
        foreach ($lieuxNonDemarrees[(string) $affectation['id']] ?? [] as $i => $lieu) {
            $pointsAVenir[] = [
                'id' => null,
                'lieu_id' => (string) $lieu['id'],
                'position' => $i,
                'numero' => isset($lieu['numero']) && $lieu['numero'] !== '' ? (string) $lieu['numero'] : null,
                'nom' => (string) $lieu['nom'],
                'adresse' => (string) $lieu['adresse'],
                'lat' => $lieu['lat'] !== null ? (float) $lieu['lat'] : null,
                'lng' => $lieu['lng'] !== null ? (float) $lieu['lng'] : null,
                'statut' => 'a_venir',
                'arrivee_prevue' => null,
                'arrivee_reelle' => null,
                'fin_sur_place' => null,
                'motif_echec' => null,
                'creneau_debut' => isset($lieu['creneau_debut']) && $lieu['creneau_debut'] !== null ? substr((string) $lieu['creneau_debut'], 0, 5) : null,
                'creneau_fin' => isset($lieu['creneau_fin']) && $lieu['creneau_fin'] !== null ? substr((string) $lieu['creneau_fin'], 0, 5) : null,
                'telephone' => isset($lieu['telephone']) && $lieu['telephone'] !== '' ? (string) $lieu['telephone'] : null,
                'livraison' => null,
            ];
        }
        $liste[] = [
            'id' => 'affectation-' . (string) $affectation['id'],
            'affectation_id' => (string) $affectation['id'],
            'statut' => 'pas_partie',
            'chauffeur' => [
                'id' => (string) $affectation['chauffeur_id'],
                'nom' => (string) $affectation['chauffeur_nom'],
                'initiales' => $initiales($affectation['chauffeur_nom']),
                'telephone' => $affectation['chauffeur_telephone'] ?? null,
            ],
            'tournee_type' => [
                'id' => (string) $affectation['tournee_type_id'],
                'nom' => (string) $affectation['tournee_type_nom'],
                'couleur' => isset($affectation['tournee_type_couleur']) && is_string($affectation['tournee_type_couleur']) && $affectation['tournee_type_couleur'] !== '' ? (string) $affectation['tournee_type_couleur'] : null,
            ],
            'depart_prevu' => $affectation['depart_prevu'],
            'depart_reel' => null,
            'fin_reelle' => null,
            'en_pause' => false,
            'pause_depuis' => null,
            'compteurs' => ['total' => count($pointsAVenir), 'livres' => 0, 'echecs' => 0, 'sautes' => 0],
            'fin_prevue' => null,
            'fin_planifiee' => null,
            'ecart_min' => null,
            'position' => null,
            'plan' => null,
            'arrets' => $pointsAVenir,
        ];
    }
    // V1.7.0.4 — Attente à quai : quai, début du déchargement et seuil (palettes seulement).
    AttenteBureau::verifier($pdo, $entrepriseId, '');
    $seuilAttente = AttenteBureau::seuil($pdo, $entrepriseId);
    if ($seuilAttente !== null) {
        $etats = AttenteBureau::etats($pdo, $entrepriseId, $tousArretIds);
        foreach ($liste as &$tournee) {
            foreach ($tournee['arrets'] as &$arret) {
                if ($arret['id'] === null) {
                    continue;
                }
                $etat = $etats[$arret['id']] ?? null;
                $arret['quai'] = $etat['quai'] ?? null;
                $arret['sans_quai'] = $etat['sans_quai'] ?? false;
                $arret['debut_dechargement'] = $etat['debut'] ?? null;
                // Arrivée sur le site : celle de l'arrêt, sinon l'ouverture de la livraison.
                $arret['arrive_le'] = $arret['arrivee_reelle'] ?? $etat['ouverte_le'] ?? null;
            }
            unset($arret);
        }
        unset($tournee);
    }
    // Perf : ETag sur le contenu (sans l'âge de la position, qui change à chaque seconde et n'est pas affiché) ;
    // le client renvoie If-None-Match et reçoit 304 sans corps tant que rien n'a bougé.
    $pourEtag = array_map(static function (array $tournee): array {
        if (isset($tournee['position']['age_s'])) {
            unset($tournee['position']['age_s']);
        }
        return $tournee;
    }, $liste);
    // V1.7.0.3 — Signalements du jour et tous les « nouveaux », en une requête groupée.
    $reponse = ['tours' => $liste]
        + ($seuilAttente !== null ? ['attente_alerte_min' => $seuilAttente] : [])
        + ($unitesJour !== null ? ['unites' => $unitesJour] : []);
    $signalements = [];
    if (\PrimeLogistics\Repositories\SignalementsRepository::tablePresente($pdo)) {
        $signalements = array_map(
            \PrimeLogistics\Repositories\SignalementsRepository::vue(...),
            \PrimeLogistics\Repositories\SignalementsRepository::pourActivite($pdo, $entrepriseId)->duJour($ids)
        );
        if ($signalements !== []) {
            $reponse['signalements'] = $signalements;
        }
    }
    // Le seuil d'attente fait partie du contenu : sans lui, un écran ouvert garderait l'ancien (304).
    $contenu = [$pourEtag, $signalements, $seuilAttente, $unitesJour];
    $etag = sha1((string) json_encode($contenu, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE));
    Response::successAvecEtag($reponse, $etag);
});

// V1.7.2 : informations groupées par date pour les popups des cartes bureau (1 seule requête par date).
$router->register('map.infos_jour', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $fuseau = new DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'));
    $dateBrute = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateBrute) === 1
        ? $dateBrute
        : (new DateTimeImmutable('now', $fuseau))->format('Y-m-d');
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    // 1. Chauffeurs affectés par tournée type à cette date.
    $stAff = $pdo->prepare(
        'SELECT a.id AS affectation_id, a.tournee_type_id, a.chauffeur_id, u.nom AS chauffeur_nom
         FROM affectations a
         JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.date = ?
         ORDER BY a.depart_prevu, u.nom'
    );
    $stAff->execute([$entrepriseId, $date]);
    $affectationsParType = [];
    foreach ($stAff->fetchAll(\PDO::FETCH_ASSOC) as $row) {
        $ttId = (string) $row['tournee_type_id'];
        $affectationsParType[$ttId][] = [
            'affectation_id' => (string) $row['affectation_id'],
            'chauffeur_id' => (string) $row['chauffeur_id'],
            'chauffeur_nom' => (string) $row['chauffeur_nom'],
        ];
    }

    // 2. Quantités préparées (`preparations.cagettes`) à cette date.
    $prepParLieu = [];
    $prepParAffLieu = [];
    try {
        $stPrep = $pdo->prepare(
            'SELECT affectation_id, lieu_id, cagettes
             FROM preparations
             WHERE entreprise_id = ? AND date = ? AND cagettes IS NOT NULL'
        );
        $stPrep->execute([$entrepriseId, $date]);
        foreach ($stPrep->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $lieuId = (string) $row['lieu_id'];
            $val = (int) $row['cagettes'];
            $prepParLieu[$lieuId] = $val;
            if ($row['affectation_id'] !== null && $row['affectation_id'] !== '') {
                $prepParAffLieu[(string) $row['affectation_id'] . '|' . $lieuId] = $val;
            }
        }
    } catch (\Throwable) {
        // Table absente (ancienne base sans migration 020).
    }

    // 3. Comptages du chargement (`chargement_cagettes`) à cette date.
    $chargParLieu = [];
    $chargParAffLieu = [];
    try {
        $stCharg = $pdo->prepare(
            'SELECT t.affectation_id, a.lieu_id, cc.nombre
             FROM chargement_cagettes cc
             JOIN chargements c ON c.id = cc.chargement_id AND c.entreprise_id = ?
             JOIN arrets a ON a.id = cc.arret_id AND a.entreprise_id = c.entreprise_id
             JOIN tournees t ON t.id = c.tournee_id AND t.entreprise_id = c.entreprise_id
             WHERE t.date = ? AND a.lieu_id IS NOT NULL'
        );
        $stCharg->execute([$entrepriseId, $date]);
        foreach ($stCharg->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            $lieuId = (string) $row['lieu_id'];
            $val = (int) $row['nombre'];
            $chargParLieu[$lieuId] = $val;
            if ($row['affectation_id'] !== null && $row['affectation_id'] !== '') {
                $chargParAffLieu[(string) $row['affectation_id'] . '|' . $lieuId] = $val;
            }
        }
    } catch (\Throwable) {
        // Tables absentes (ancienne base sans migration 020).
    }

    Response::success([
        'date' => $date,
        'affectations_par_type' => $affectationsParType,
        'preparations_par_lieu' => $prepParLieu,
        'preparations_par_aff_lieu' => $prepParAffLieu,
        'chargements_par_lieu' => $chargParLieu,
        'chargements_par_aff_lieu' => $chargParAffLieu,
    ]);
});
