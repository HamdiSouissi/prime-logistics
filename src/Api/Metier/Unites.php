<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\PointsAffectationRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SignalementsRepository;
use PrimeLogistics\Repositories\UnitesRepository;
use PrimeLogistics\Services\Livraison\CodeCollecte;
use PrimeLogistics\Services\Livraison\CodePalette;
use PrimeLogistics\Services\Livraison\ConfigurationLivraison;

/**
 * V1.7.0.1 — API métier : colis (unités scannées). Rôles et CSRF sont appliqués
 * par la garde ; chaque requête impose l'entreprise de la session.
 */

$uniteUuid = static fn (mixed $v): ?string => is_string($v) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v) === 1
    ? strtolower($v) : null;

$uniteDate = static function (mixed $v): ?string {
    if (!is_string($v)) {
        return null;
    }
    $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $v);

    return $d !== false && $d->format('Y-m-d') === $v ? $v : null;
};

$uniteAujourdhui = static fn (): string => (new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d');

$uniteVue = static fn (array $u): array => [
    'id' => (string) $u['id'],
    'lieu_id' => $u['lieu_id'],
    'arret_id' => $u['arret_id'],
    'tournee_id' => $u['tournee_id'],
    'demande_id' => $u['demande_id'] ?? null,
    'date' => (string) $u['date'],
    'sens' => (string) ($u['sens'] ?? 'livraison'),
    'nature' => (string) $u['nature'],
    'code' => (string) $u['code'],
    'libelle' => $u['libelle'],
    'poids_g' => $u['poids_g'] !== null ? (int) $u['poids_g'] : null,
    'statut' => (string) $u['statut'],
    'motif' => $u['motif'],
    'note' => $u['note'],
    'source' => (string) $u['source'],
    'statut_le' => $u['statut_le'],
    'zone' => $u['zone'] ?? null,
    'surveille' => !empty($u['surveille']),
    'scelle_depart' => $u['scelle_depart'] ?? null,
    'scelle_arrivee' => $u['scelle_arrivee'] ?? null,
    'rendu_le' => $u['rendu_le'] ?? null,
    'depot_etat' => $u['depot_etat'] ?? null,
    'depot_le' => $u['depot_le'] ?? null,
    'depot_note' => $u['depot_note'] ?? null,
];

/** Lieu (non archivé ou non) de l'entreprise : sinon 404. */
$uniteLieu = static function (\PDO $pdo, string $entrepriseId, ?string $lieuId): string {
    if ($lieuId !== null) {
        $st = $pdo->prepare('SELECT 1 FROM lieux WHERE entreprise_id = ? AND id = ?');
        $st->execute([$entrepriseId, $lieuId]);
        if ($st->fetchColumn() !== false) {
            return $lieuId;
        }
    }
    Response::error('PLACE_NOT_FOUND', 'Choisissez un point de livraison.', 404);
};

$router->register('unites.liste', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $uniteDate, $uniteAujourdhui, $uniteVue): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $date = $uniteDate($payload['date'] ?? null) ?? $uniteAujourdhui();
    $statut = in_array($payload['statut'] ?? null, UnitesRepository::STATUTS, true) ? (string) $payload['statut'] : null;
    $recherche = is_string($payload['recherche'] ?? null) ? mb_substr(trim($payload['recherche']), 0, 80) : '';

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $repo = new UnitesRepository($pdo, $entrepriseId);
    $lignes = $repo->liste($date);

    // Tournée et chauffeur prévus, tant que le colis n'est pas chargé.
    $colCouleur = \PrimeLogistics\Support\CouleursTournees::colonnePresente($pdo) ? 'tt.couleur' : 'NULL';
    $st = $pdo->prepare(
        "SELECT a.id, a.tournee_type_id, a.ordre_chauffeur_json, tt.nom AS tournee_nom, {$colCouleur} AS tournee_couleur, u.nom AS chauffeur_nom
         FROM affectations a
         LEFT JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
         LEFT JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.date = ?"
    );
    $st->execute([$entrepriseId, $date]);
    $affectations = $st->fetchAll(\PDO::FETCH_ASSOC);
    $prevu = [];
    $effectifs = (new PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs($affectations);
    foreach ($affectations as $aff) {
        foreach ($effectifs[(string) $aff['id']] ?? [] as $lieu) {
            $prevu[(string) $lieu['id']] ??= ['tournee' => $aff['tournee_nom'], 'tournee_couleur' => $aff['tournee_couleur'] ?? null, 'chauffeur' => $aff['chauffeur_nom']];
        }
    }

    $totaux = array_fill_keys(UnitesRepository::STATUTS, 0);
    $nonAffectes = [];
    foreach ($lignes as $l) {
        $totaux[(string) $l['statut']]++;
        $lieu = $l['lieu_id'] !== null ? (string) $l['lieu_id'] : null;
        if ($lieu !== null && $l['tournee_id'] === null && !isset($prevu[$lieu])) {
            $nonAffectes[$lieu] = true;
        }
    }
    $vue = static function (array $l) use ($uniteVue, $prevu, $date): array {
        $plan = $l['date'] === $date ? ($prevu[(string) $l['lieu_id']] ?? null) : null;

        return $uniteVue($l) + [
            'point' => $l['lieu_id'] === null ? null : [
                'id' => (string) $l['lieu_id'], 'nom' => $l['point_nom'], 'adresse' => $l['point_adresse'],
                'numero' => $l['point_numero'], 'type' => $l['point_type'],
                'lat' => $l['point_lat'] !== null ? (float) $l['point_lat'] : null,
                'lng' => $l['point_lng'] !== null ? (float) $l['point_lng'] : null,
            ],
            'tournee_nom' => $l['tournee_id'] !== null ? ($l['tournee_nom'] ?? 'Tournée libre') : ($plan['tournee'] ?? null),
            'tournee_couleur' => $l['tournee_couleur'] ?? ($plan['tournee_couleur'] ?? null),
            'chauffeur_nom' => $l['chauffeur_nom'] ?? ($plan['chauffeur'] ?? null),
        ];
    };
    $filtrees = $statut === null && $recherche === '' ? $lignes : $repo->liste($date, $statut, $recherche);

    // V1.7.0.3 — Plages des zones, pour les étiquettes et les filtres de l'écran des bacs.
    $definition = ConfigurationLivraison::definitionPour($pdo, $entrepriseId, (new EntreprisesRepository($pdo, $entrepriseId))->find()['activite'] ?? null);

    $reserves = empty($definition['modules']['reserves']) || !SignalementsRepository::reservesPretes($pdo)
        ? [] : ['reserves' => SignalementsRepository::pourTournee($pdo, $entrepriseId, true)->codesReserves($date)];

    Response::success($reserves + (empty($definition['modules']['signalements']) ? [] : [
        'zones' => ConfigurationLivraison::zones(new LivraisonsRepository($pdo, $entrepriseId), $definition),
    ]) + [
        'date' => $date,
        'unites' => array_map($vue, $filtrees),
        'totaux' => $totaux,
        'total' => count($lignes),
        'points_non_affectes' => array_keys($nonAffectes),
        'a_replanifier' => array_map($vue, $repo->aReplanifier($uniteAujourdhui())),
    ]);
});

$router->register('unites.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $uniteUuid, $uniteDate, $uniteLieu): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $repo = new UnitesRepository($pdo, $entrepriseId);

    $id = $uniteUuid($payload['id'] ?? null);
    $existante = null;
    if ($id !== null) {
        $existante = $repo->trouver($id);
        if ($existante === null) {
            Response::error('UNITE_INTROUVABLE', 'Colis introuvable.', 404);
        }
        if ($existante['statut'] !== 'attendu') {
            Response::error('UNITE_VERROUILLEE', 'Ce colis est déjà chargé : il ne peut plus être modifié.', 409);
        }
    }
    $date = $existante !== null ? (string) $existante['date'] : $uniteDate($payload['date'] ?? null);
    if ($date === null) {
        Response::error('INVALID_DATE', 'Choisissez une date de livraison.', 400);
    }
    $lieuId = $uniteLieu($pdo, $entrepriseId, $uniteUuid($payload['lieu_id'] ?? null));
    $code = is_string($payload['code'] ?? null) ? trim((string) preg_replace('/[\x00-\x1F\x7F]+/', '', $payload['code'])) : '';
    $activiteDef = ConfigurationLivraison::definitionPour($pdo, $entrepriseId, (new EntreprisesRepository($pdo, $entrepriseId))->find()['activite'] ?? null);
    $estCollecte = ($activiteDef['unite']['sens'] ?? 'livraison') === 'collecte';
    $code = $estCollecte ? CodeCollecte::normaliser($code) : CodePalette::normaliser($code, (string) $activiteDef['unite']['nature']);
    if (mb_strlen($code) > 64) {
        Response::error('INVALID_CODE', 'Le code ne doit pas dépasser 64 caractères.', 400);
    }
    if ($code === '') {
        $code = $estCollecte
            ? CodeCollecte::genererUnique(static fn (string $c): bool => $repo->parCode($date, $c) !== null)
            : $repo->codeSuivant($date);
    }
    $libelle = is_string($payload['libelle'] ?? null) && trim($payload['libelle']) !== '' ? mb_substr(trim($payload['libelle']), 0, 160) : null;
    $poids = is_numeric($payload['poids_g'] ?? null) ? max(0, min(100000000, (int) $payload['poids_g'])) : null;

    $double = $repo->parCode($date, $code);
    if ($double !== null && $double['id'] !== $id) {
        Response::error('UNITE_EN_DOUBLE', 'Ce code existe déjà ce jour-là.', 409);
    }
    // Activité à zones de température : la zone est obligatoire, jamais choisie au hasard.
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    $definition = ConfigurationLivraison::definitionPour($pdo, $entrepriseId, $entreprise['activite'] ?? null);
    $zones = ConfigurationLivraison::zones(new LivraisonsRepository($pdo, $entrepriseId), $definition);
    $zone = null;
    $surveille = null;
    if ($zones !== []) {
        $zone = is_string($payload['zone'] ?? null) ? $payload['zone'] : ($existante['zone'] ?? null);
        if (!in_array($zone, array_column($zones, 'code'), true)) {
            Response::error('INVALID_ZONE', 'Choisissez la zone de température.', 400);
        }
        $surveille = array_key_exists('surveille', $payload) ? !empty($payload['surveille']) : !empty($existante['surveille']);
    }
    $nature = (string) $definition['unite']['nature'];
    try {
        if ($id === null) {
            $id = $repo->creer(['lieu_id' => $lieuId, 'date' => $date, 'sens' => $estCollecte ? 'collecte' : 'livraison', 'code' => $code, 'libelle' => $libelle, 'poids_g' => $poids, 'source' => 'saisie',
                'nature' => in_array($nature, ['colis', 'bac', 'palette', 'contenant'], true) ? $nature : 'colis', 'zone' => $zone, 'surveille' => $surveille]);
        } else {
            $repo->corriger($id, $lieuId, $code, $libelle, $poids, $zone, $surveille);
        }
    } catch (\PDOException $erreur) {
        if (($erreur->errorInfo[1] ?? null) === 1062) {
            Response::error('UNITE_EN_DOUBLE', 'Ce code existe déjà ce jour-là.', 409);
        }
        throw $erreur;
    }
    Response::success(['id' => $id, 'code' => $code]);
});

/** @return list<string> */
$uniteIds = static function (mixed $brut) use ($uniteUuid): array {
    $ids = is_array($brut) ? array_values(array_unique(array_filter(array_map($uniteUuid, $brut)))) : [];
    if ($ids === [] || count($ids) > 200) {
        Response::error('INVALID_SELECTION', 'Sélectionnez de 1 à 200 colis.', 400);
    }

    return $ids;
};

$router->register('unites.supprimer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $uniteIds): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $ids = $uniteIds($request->json()['ids'] ?? null);
    $repo = new UnitesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $supprimes = 0;
    $refus = [];
    foreach ($ids as $id) {
        if ($repo->supprimerAttendue($id)) {
            $supprimes++;
        } elseif (($u = $repo->trouver($id)) !== null) {
            $refus[] = (string) $u['code'];
        }
    }
    Response::success(['supprimes' => $supprimes, 'refus' => $refus]);
});

$router->register('unites.replanifier', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $uniteIds, $uniteDate, $uniteAujourdhui): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $ids = $uniteIds($payload['ids'] ?? null);
    $date = $uniteDate($payload['date'] ?? null);
    if ($date === null) {
        Response::error('INVALID_DATE', 'Choisissez la nouvelle date.', 400);
    }
    $pdo = $pdoDeSession($session);
    $repo = new UnitesRepository($pdo, (string) $session['entreprise_id']);
    $crees = 0;
    $refus = [];
    $aujourdhui = $uniteAujourdhui();
    Repository::enTransaction($pdo, static function () use ($pdo, $session, $repo, $ids, $date, $aujourdhui, &$crees, &$refus): void {
        $demandesRepo = \PrimeLogistics\Repositories\DemandesRepository::tablePresente($pdo)
            ? new \PrimeLogistics\Repositories\DemandesRepository($pdo, (string) $session['entreprise_id'])
            : null;
        foreach ($ids as $id) {
            $u = $repo->trouver($id);
            if ($u === null) {
                continue;
            }
            // L'ancienne unité reste : on en crée une « attendu » à la nouvelle date.
            // « attendu » : seulement un colis jamais chargé d'un jour passé.
            $nonRemis = in_array($u['statut'], ['retour', 'manquant'], true)
                || ($u['statut'] === 'attendu' && $u['date'] < $aujourdhui);
            if (!$nonRemis || $date <= $u['date'] || $repo->parCode($date, (string) $u['code']) !== null || $repo->dejaReplanifiee((string) $u['code'], (string) $u['date'])) {
                $refus[] = (string) $u['code'];
                continue;
            }
            $nouvelleDemandeId = null;
            if (($u['sens'] ?? 'livraison') === 'collecte' && $demandesRepo !== null && !empty($u['lieu_id'])) {
                $sourceDemande = !empty($u['demande_id']) ? $demandesRepo->trouver((string) $u['demande_id']) : null;
                $nouvelleDemandeId = $demandesRepo->creerOuActiver([
                    'lieu_id' => $u['lieu_id'],
                    'date' => $date,
                    'creneau_debut' => $sourceDemande['creneau_debut'] ?? null,
                    'creneau_fin' => $sourceDemande['creneau_fin'] ?? null,
                    'email' => $sourceDemande['email'] ?? null,
                    'consigne' => $sourceDemande['consigne'] ?? null,
                ]);
            }
            $repo->creer([
                'lieu_id' => $u['lieu_id'], 'demande_id' => $nouvelleDemandeId, 'date' => $date, 'sens' => $u['sens'] ?? 'livraison', 'nature' => $u['nature'], 'code' => $u['code'],
                'libelle' => $u['libelle'], 'poids_g' => $u['poids_g'], 'source' => 'saisie',
                'zone' => $u['zone'] ?? null, 'surveille' => !empty($u['surveille']),
            ]);
            $crees++;
        }
    });
    Response::success(['crees' => $crees, 'refus' => $refus]);
});

$router->register('unites.tournee', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $uniteUuid, $uniteVue): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $chauffeurId = (string) $session['utilisateur']['id'];
    $tourneeId = $uniteUuid($payload['tournee_id'] ?? null);
    $affectationId = $uniteUuid($payload['affectation_id'] ?? null);

    $tournee = null;
    if ($tourneeId !== null) {
        $st = $pdo->prepare('SELECT id, date, affectation_id FROM tournees WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ?');
        $st->execute([$entrepriseId, $tourneeId, $chauffeurId]);
        $tournee = $st->fetch(\PDO::FETCH_ASSOC) ?: null;
        $affectationId = $tournee['affectation_id'] ?? $affectationId;
    }
    $affectation = null;
    if ($affectationId !== null) {
        $st = $pdo->prepare('SELECT id, date, tournee_type_id, ordre_chauffeur_json FROM affectations WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ?');
        $st->execute([$entrepriseId, $affectationId, $chauffeurId]);
        $affectation = $st->fetch(\PDO::FETCH_ASSOC) ?: null;
    }
    if ($tournee === null && $affectation === null) {
        Response::error('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
    }

    $lieux = [];
    if ($affectation !== null) {
        foreach ((new PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs([$affectation])[(string) $affectation['id']] ?? [] as $lieu) {
            $lieux[(string) $lieu['id']] = true;
        }
    }
    if ($tournee !== null) {
        $st = $pdo->prepare('SELECT lieu_id FROM arrets WHERE entreprise_id = ? AND tournee_id = ? AND lieu_id IS NOT NULL');
        $st->execute([$entrepriseId, $tourneeId]);
        foreach ($st->fetchAll(\PDO::FETCH_COLUMN) as $lieuId) {
            $lieux[(string) $lieuId] = true;
        }
    }
    $date = (string) ($tournee['date'] ?? $affectation['date']);
    $repo = new UnitesRepository($pdo, $entrepriseId);
    $courante = $tournee !== null ? $tourneeId : null;
    $lignes = $repo->pourTournee($date, array_map('strval', array_keys($lieux)), $courante);
    // Échec replanifié le même jour : le retour d'une autre tournée est de nouveau à charger.
    foreach ($lignes as $i => $u) {
        if ($u['statut'] === 'retour' && $repo->retourDUneAutreTournee($u, $courante)) {
            $lignes[$i]['statut'] = 'attendu';
            $lignes[$i]['rendu_le'] = null;
        }
    }

    // V1.7.0.4 — Charge utile du camion, pour le poids chargé.
    $chargeUtile = null;
    $st = $pdo->prepare("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'profils_transport'");
    $st->execute();
    if ((int) $st->fetchColumn() === 1) {
        $st = $pdo->prepare('SELECT charge_utile_kg FROM profils_transport WHERE entreprise_id = ? AND utilisateur_id = ?');
        $st->execute([$entrepriseId, $chauffeurId]);
        $valeur = $st->fetchColumn();
        $chargeUtile = is_numeric($valeur) && (float) $valeur > 0 ? (int) $valeur : null;
    }

    Response::success([
        'charge_utile_kg' => $chargeUtile,
        'date' => $date,
        'unites' => array_map(static fn (array $u): array => $uniteVue($u) + [
            'autre_camion' => (($u['sens'] ?? 'livraison') === 'collecte' ? $u['statut'] === 'collecte' : $u['statut'] === 'charge')
                && $u['tournee_id'] !== null && $u['tournee_id'] !== $tourneeId,
        ], $lignes),
    ]);
});
