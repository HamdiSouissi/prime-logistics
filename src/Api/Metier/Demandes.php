<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\BordereauxRepository;
use PrimeLogistics\Repositories\DemandesRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\PointsAffectationRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SignalementsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\UnitesRepository;
use PrimeLogistics\Services\Livraison\BordereauPdf;
use PrimeLogistics\Services\Livraison\BordereauService;
use PrimeLogistics\Services\Livraison\CodeCollecte;
use PrimeLogistics\Services\ScheduleFileService;
use PrimeLogistics\Security\RateLimiter;

/**
 * V1.7.0.5 — API métier : demandes d'enlèvement, séries hebdomadaires,
 * bordereaux de collecte PDF/e-mail, et résolution d'écarts au dépôt.
 */

$demandeUuid = static fn (mixed $v): ?string => is_string($v) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v) === 1
    ? strtolower($v) : null;

$demandeDate = static function (mixed $v): ?string {
    if (!is_string($v)) {
        return null;
    }
    $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $v);

    return $d !== false && $d->format('Y-m-d') === $v ? $v : null;
};

$demandeHeure = static function (mixed $v): ?string {
    if ($v === null || $v === '') {
        return null;
    }
    if (!is_string($v) && !is_numeric($v)) {
        return null;
    }
    $propre = trim((string) $v);
    if (preg_match('/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/', $propre, $m) === 1) {
        return sprintf('%02d:%02d:%02d', (int) $m[1], (int) $m[2], isset($m[3]) ? (int) $m[3] : 0);
    }
    if (preg_match('/^([01]?\d|2[0-3])\s*[hH]\s*([0-5]\d)?$/', $propre, $m) === 1) {
        return sprintf('%02d:%02d:00', (int) $m[1], isset($m[2]) && $m[2] !== '' ? (int) $m[2] : 0);
    }

    return null;
};

$demandeAujourdhui = static fn (): string => (new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d');

$demandeValiderLignes = static function (mixed $brutes) use ($demandeUuid): array {
    if (!is_array($brutes) || $brutes === []) {
        Response::error('INVALID_UNITS', 'Ajoutez au moins une unité à enlever.', 400);
    }
    $lignes = [];
    $total = 0;
    foreach ($brutes as $b) {
        if (!is_array($b)) {
            continue;
        }
        $nb = isset($b['nombre']) && is_numeric($b['nombre']) ? (int) $b['nombre'] : 1;
        if ($nb < 1 || $nb > 200) {
            Response::error('INVALID_UNITS', 'Le nombre d’unités doit être compris entre 1 et 200.', 400);
        }
        $total += $nb;
        $contenu = is_string($b['contenu'] ?? null) && trim($b['contenu']) !== ''
            ? mb_substr(trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $b['contenu'])), 0, 160)
            : null;
        $poidsG = null;
        if (isset($b['poids_g']) && is_numeric($b['poids_g']) && (float) $b['poids_g'] >= 0) {
            $poidsG = min(100000000, (int) round((float) $b['poids_g']));
        } elseif (isset($b['poids_kg']) && $b['poids_kg'] !== '' && is_numeric(str_replace(',', '.', (string) $b['poids_kg']))) {
            $kg = (float) str_replace(',', '.', (string) $b['poids_kg']);
            if ($kg >= 0) {
                $poidsG = min(100000000, (int) round($kg * 1000));
            }
        }
        $code = is_string($b['code'] ?? null) && trim($b['code']) !== '' ? mb_substr(trim($b['code']), 0, 64) : null;
        $ids = [];
        if (is_array($b['ids'] ?? null)) {
            foreach ($b['ids'] as $rawId) {
                $uid = $demandeUuid($rawId);
                if ($uid !== null) {
                    $ids[] = $uid;
                }
            }
            $ids = array_values(array_unique($ids));
        }
        $lignes[] = ['contenu' => $contenu, 'nombre' => $nb, 'poids_g' => $poidsG, 'code' => $code, 'ids' => $ids];
    }
    if ($total < 1 || $total > 200) {
        Response::error('INVALID_UNITS', 'Une demande compte entre 1 et 200 unités.', 400);
    }

    return $lignes;
};

$router->register('demandes.liste', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeDate, $demandeAujourdhui): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $aujourdhui = $demandeAujourdhui();
    $date = $demandeDate($payload['date'] ?? null) ?? $aujourdhui;
    $recherche = is_string($payload['recherche'] ?? null) ? mb_substr(trim($payload['recherche']), 0, 80) : '';

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $demandesRepo = new DemandesRepository($pdo, $entrepriseId);
    $unitesRepo = new UnitesRepository($pdo, $entrepriseId);

    // Génère les demandes manquantes des 4 prochaines semaines (idempotent) et réessaie 1 bordereau en attente.
    $demandesRepo->genererOccurrencesSeries($aujourdhui, 4);
    (new BordereauService($pdo, $entrepriseId))->reessayerEnAttente(1);

    $demandes = $demandesRepo->listeJour($date);
    $unitesJour = array_values(array_filter(
        $unitesRepo->liste($date),
        static fn (array $u): bool => ($u['sens'] ?? 'livraison') === 'collecte'
    ));

    // Tournées prévues du jour (affectations) + arrêts existants + bordereaux
    $colCouleur = \PrimeLogistics\Support\CouleursTournees::colonnePresente($pdo) ? 'tt.couleur' : 'NULL';
    $stAff = $pdo->prepare(
        "SELECT a.id, a.date, a.tournee_type_id, a.ordre_chauffeur_json, tt.nom AS tournee_nom, {$colCouleur} AS tournee_couleur, u.nom AS chauffeur_nom
         FROM affectations a
         LEFT JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
         LEFT JOIN utilisateurs u ON u.id = a.chauffeur_id AND u.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.date = ?"
    );
    $stAff->execute([$entrepriseId, $date]);
    $affectations = $stAff->fetchAll(\PDO::FETCH_ASSOC);
    $prevu = [];
    $effectifs = (new PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs($affectations);
    foreach ($affectations as $aff) {
        foreach ($effectifs[(string) $aff['id']] ?? [] as $lieu) {
            $prevu[(string) $lieu['id']] ??= ['tournee' => $aff['tournee_nom'], 'tournee_couleur' => $aff['tournee_couleur'] ?? null, 'chauffeur' => $aff['chauffeur_nom']];
        }
    }

    // Arrêts du jour (statut, motif_echec, livraison_id) par lieu_id
    $sqlCouleur = \PrimeLogistics\Support\CouleursTournees::colonnePresente($pdo) ? TourneesRepository::SQL_COULEUR : 'NULL';
    $stArr = $pdo->prepare(
        'SELECT a.id AS arret_id, a.lieu_id, a.statut AS arret_statut, a.motif_echec, a.tournee_id,
                l.id AS livraison_id, l.statut AS livraison_statut,
                ' . TourneesRepository::SQL_NOM . ' AS tournee_nom, ' . $sqlCouleur . ' AS tournee_couleur, u.nom AS chauffeur_nom
         FROM arrets a
         JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
         LEFT JOIN livraisons l ON l.arret_id = a.id AND l.entreprise_id = a.entreprise_id
         LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND t.date = ? AND a.lieu_id IS NOT NULL'
    );
    $stArr->execute([$entrepriseId, $date]);
    $arretsParLieu = [];
    $livraisonIds = [];
    foreach ($stArr->fetchAll(\PDO::FETCH_ASSOC) as $a) {
        $arretsParLieu[(string) $a['lieu_id']] = $a;
        if (!empty($a['livraison_id'])) {
            $livraisonIds[] = (string) $a['livraison_id'];
        }
    }
    $bordereauxParLiv = (new BordereauxRepository($pdo, $entrepriseId))->parLivraisons($livraisonIds);

    // Groupement des unités par demande_id ou lieu_id
    $unitesParDemande = [];
    $unitesSansDemandeParLieu = [];
    foreach ($unitesJour as $u) {
        if (!empty($u['demande_id'])) {
            $unitesParDemande[(string) $u['demande_id']][] = $u;
        } elseif (!empty($u['lieu_id'])) {
            $unitesSansDemandeParLieu[(string) $u['lieu_id']][] = $u;
        }
    }

    $vuesDemandes = [];
    $pointsNonAffectes = [];
    $totalEnlevees = 0;
    $totalAttendues = 0;
    $totalEchecs = 0;

    foreach ($demandes as $d) {
        $did = (string) $d['id'];
        $lieuId = (string) $d['lieu_id'];
        $unites = array_merge($unitesParDemande[$did] ?? [], $unitesSansDemandeParLieu[$lieuId] ?? []);
        unset($unitesSansDemandeParLieu[$lieuId]);

        $enlevees = 0;
        $pasPretes = 0;
        $attendues = 0;
        $imprevues = 0;
        $poidsG = 0;
        foreach ($unites as $u) {
            if ($u['statut'] === 'collecte') {
                $enlevees++;
            } elseif ($u['statut'] === 'manquant') {
                $pasPretes++;
            } else {
                $attendues++;
            }
            if (($u['source'] ?? '') === 'scan') {
                $imprevues++;
            }
            if ($u['poids_g'] !== null) {
                $poidsG += (int) $u['poids_g'];
            }
        }
        // Les imprévues s'ajoutent aux deux nombres (enlevées et attendues).
        $totalDemande = count($unites);
        $totalEnlevees += $enlevees;
        $totalAttendues += $totalDemande;

        $arret = $arretsParLieu[$lieuId] ?? null;
        $plan = $prevu[$lieuId] ?? null;
        if ($arret === null && $plan === null) {
            $pointsNonAffectes[$lieuId] = true;
        }

        // État calculé : À venir, Enlevée, Partielle, ou le motif de l'échec.
        $etat = 'a_venir';
        $etatLibelle = 'À venir';
        if ($arret !== null && in_array($arret['arret_statut'], ['echec', 'echec_reussi', 'echec_echoue'], true)) {
            $etat = 'echec';
            $etatLibelle = !empty($arret['motif_echec']) ? (string) $arret['motif_echec'] : 'Échec';
            $totalEchecs++;
        } elseif ($enlevees > 0 && $attendues === 0 && $pasPretes === 0) {
            $etat = 'enlevee';
            $etatLibelle = 'Enlevée';
        } elseif ($enlevees > 0 && ($pasPretes > 0 || $attendues > 0)) {
            $etat = 'partielle';
            $etatLibelle = 'Partielle';
        } elseif ($pasPretes > 0 && $enlevees === 0 && $attendues === 0) {
            $etat = 'echec';
            $etatLibelle = (string) ($unites[0]['motif'] ?: 'Pas prête');
            $totalEchecs++;
        }

        $livId = $arret['livraison_id'] ?? null;
        $bordereau = $livId !== null ? ($bordereauxParLiv[(string) $livId] ?? null) : null;

        if ($recherche !== '') {
            $q = mb_strtolower($recherche, 'UTF-8');
            $match = str_contains(mb_strtolower((string) ($d['point_nom'] ?? ''), 'UTF-8'), $q)
                || str_contains(mb_strtolower((string) ($d['point_adresse'] ?? ''), 'UTF-8'), $q);
            if (!$match) {
                foreach ($unites as $u) {
                    if (str_contains(mb_strtolower((string) $u['code'], 'UTF-8'), $q)) {
                        $match = true;
                        break;
                    }
                }
            }
            if (!$match) {
                continue;
            }
        }

        $vuesDemandes[] = [
            'id' => $did,
            'lieu_id' => $lieuId,
            'date' => (string) $d['date'],
            'creneau_debut' => $d['creneau_debut'] !== null ? substr((string) $d['creneau_debut'], 0, 5) : null,
            'creneau_fin' => $d['creneau_fin'] !== null ? substr((string) $d['creneau_fin'], 0, 5) : null,
            'email' => $d['email'] ?? $d['point_email'] ?? null,
            'email_demande' => $d['email'],
            'consigne' => $d['consigne'],
            'serie_id' => $d['serie_id'],
            'point' => [
                'id' => $lieuId,
                'nom' => $d['point_nom'],
                'adresse' => $d['point_adresse'],
                'type' => $d['point_type'],
                'telephone' => $d['point_telephone'],
                'email' => $d['point_email'],
                'lat' => $d['point_lat'] !== null ? (float) $d['point_lat'] : null,
                'lng' => $d['point_lng'] !== null ? (float) $d['point_lng'] : null,
            ],
            'tournee_nom' => $arret !== null ? ($arret['tournee_nom'] ?? 'Tournée libre') : ($plan['tournee'] ?? null),
            'chauffeur_nom' => $arret !== null ? $arret['chauffeur_nom'] : ($plan['chauffeur'] ?? null),
            'arret_id' => $arret['arret_id'] ?? null,
            'livraison_id' => $livId,
            'etat' => $etat,
            'etat_libelle' => $etatLibelle,
            'enlevees' => $enlevees,
            'attendues' => $totalDemande,
            'pas_pretes' => $pasPretes,
            'imprevues' => $imprevues,
            'poids_g' => $poidsG > 0 ? $poidsG : null,
            'bordereau' => $bordereau === null ? null : [
                'id' => (string) $bordereau['id'],
                'numero' => (string) $bordereau['numero'],
                'email' => $bordereau['email'],
                'envoye_le' => $bordereau['envoye_le'],
                'tentatives' => (int) $bordereau['tentatives'],
            ],
            'unites' => array_map(static fn (array $u): array => [
                'id' => (string) $u['id'],
                'code' => (string) $u['code'],
                'libelle' => $u['libelle'],
                'poids_g' => $u['poids_g'] !== null ? (int) $u['poids_g'] : null,
                'statut' => (string) $u['statut'],
                'motif' => $u['motif'],
                'source' => (string) $u['source'],
                'depot_etat' => $u['depot_etat'] ?? null,
                'depot_le' => $u['depot_le'] ?? null,
                'depot_note' => $u['depot_note'] ?? null,
            ], $unites),
        ];
    }

    // Onglet « À reprogrammer » : échecs et unités pas prêtes + demandes passées non visitées (sans doublon)
    $passeesNonVisitees = $demandesRepo->passeesNonVisitees($aujourdhui);
    $demandesPasseesIds = [];
    foreach ($passeesNonVisitees as $dp) {
        $demandesPasseesIds[(string) $dp['id']] = true;
    }
    $aReprogUnites = array_values(array_filter(
        $unitesRepo->aReplanifier(date('Y-m-d', strtotime($aujourdhui . ' +1 day'))),
        static fn (array $u): bool => ($u['sens'] ?? 'livraison') === 'collecte'
            && ($u['statut'] === 'manquant' || ($u['statut'] === 'attendu' && $u['date'] < $aujourdhui))
            && !isset($demandesPasseesIds[(string) ($u['demande_id'] ?? '')])
    ));

    // Onglet « Écarts » : unités enlevées de tournées terminées pas encore pointées au dépôt
    $stNonPointees = $pdo->prepare(
        "SELECT t.id AS tournee_id, " . TourneesRepository::SQL_NOM . " AS tournee_nom, t.date,
                u.nom AS chauffeur_nom, COUNT(un.id) AS nb
         FROM unites un
         JOIN tournees t ON t.id = un.tournee_id AND t.entreprise_id = un.entreprise_id
         LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
         WHERE un.entreprise_id = ? AND un.sens = 'collecte' AND un.statut = 'collecte'
           AND un.depot_etat IS NULL AND t.statut = 'terminee' AND t.date >= DATE_SUB(?, INTERVAL 7 DAY)
         GROUP BY t.id, t.date, u.nom
         ORDER BY t.date DESC"
    );
    $stNonPointees->execute([$entrepriseId, $aujourdhui]);
    $nonPointeesDepot = $stNonPointees->fetchAll(\PDO::FETCH_ASSOC);

    Response::success([
        'date' => $date,
        'demandes' => $vuesDemandes,
        'totaux' => [
            'demandes' => count($vuesDemandes),
            'enlevees' => $totalEnlevees,
            'attendues' => $totalAttendues,
            'echecs' => $totalEchecs,
        ],
        'points_non_affectes' => array_keys($pointsNonAffectes),
        'a_reprogrammer' => $aReprogUnites,
        'demandes_passees_non_visitees' => $passeesNonVisitees,
        'non_pointees_depot' => $nonPointeesDepot,
    ]);
});

$router->register('demandes.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeUuid, $demandeDate, $demandeHeure, $demandeValiderLignes): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $repo = new DemandesRepository($pdo, $entrepriseId);

    $id = $demandeUuid($payload['id'] ?? null);
    $date = $demandeDate($payload['date'] ?? null);
    if ($date === null) {
        Response::error('INVALID_DATE', 'Choisissez une date d’enlèvement.', 400);
    }

    // Expéditeur existant ou création rapide
    $lieuId = $demandeUuid($payload['lieu_id'] ?? null);
    if ($lieuId !== null) {
        $st = $pdo->prepare('SELECT id FROM lieux WHERE entreprise_id = ? AND id = ?');
        $st->execute([$entrepriseId, $lieuId]);
        if ($st->fetchColumn() === false) {
            Response::error('PLACE_NOT_FOUND', 'Expéditeur introuvable.', 404);
        }
    } elseif (is_array($payload['nouveau_point'] ?? null)) {
        $np = $payload['nouveau_point'];
        $nom = is_string($np['nom'] ?? null) ? trim($np['nom']) : '';
        $adresse = is_string($np['adresse'] ?? null) ? trim($np['adresse']) : '';
        if ($nom === '' || $adresse === '') {
            Response::error('INVALID_PLACE', 'Nom et adresse de l’expéditeur requis.', 400);
        }
        $lat = filter_var($np['lat'] ?? null, FILTER_VALIDATE_FLOAT);
        $lng = filter_var($np['lng'] ?? null, FILTER_VALIDATE_FLOAT);
        if ($lat === false || $lng === false || !is_finite($lat) || !is_finite($lng)
            || $lat < -90.0 || $lat > 90.0 || $lng < -180.0 || $lng > 180.0
            || (abs($lat) < 0.0001 && abs($lng) < 0.0001)
        ) {
            Response::error('INVALID_COORDS', 'Adresse introuvable : vérifiez l’adresse de l’expéditeur.', 400);
        }
        $lieuId = Repository::uuid();
        (new LieuxRepository($pdo, $entrepriseId))->save([
            'id' => $lieuId,
            'nom' => mb_substr($nom, 0, 120),
            'adresse' => mb_substr($adresse, 0, 255),
            'lat' => (float) $lat,
            'lng' => (float) $lng,
            'type' => ($np['type'] ?? 'magasin') === 'boutique' ? 'boutique' : 'magasin',
            'telephone' => is_string($np['telephone'] ?? null) && trim($np['telephone']) !== '' ? mb_substr(trim($np['telephone']), 0, 40) : null,
            'email' => is_string($np['email'] ?? null) && trim($np['email']) !== '' ? mb_substr(trim($np['email']), 0, 160) : null,
        ]);
    } else {
        Response::error('PLACE_NOT_FOUND', 'Choisissez un expéditeur.', 400);
    }

    $creneauDebut = $demandeHeure($payload['creneau_debut'] ?? null);
    $creneauFin = $demandeHeure($payload['creneau_fin'] ?? null);
    if ($creneauDebut !== null && $creneauFin !== null && $creneauFin <= $creneauDebut) {
        Response::error('INVALID_WINDOW', 'La fin du créneau doit être après le début.', 400);
    }
    $email = is_string($payload['email'] ?? null) && trim($payload['email']) !== '' ? mb_substr(trim($payload['email']), 0, 160) : null;
    if ($email !== null && filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        Response::error('INVALID_EMAIL', 'Adresse e-mail invalide.', 400);
    }
    $consigne = is_string($payload['consigne'] ?? null) && trim($payload['consigne']) !== '' ? mb_substr(trim($payload['consigne']), 0, 200) : null;
    $lignes = $demandeValiderLignes($payload['unites'] ?? null);
    $repeter = !empty($payload['repeter']);
    $arreterRepetition = !empty($payload['arreter_repetition']);
    $portee = ($payload['portee'] ?? 'date') === 'suivantes' ? 'suivantes' : 'date';
    $choixCreneau = is_string($payload['choix_creneau'] ?? null) ? $payload['choix_creneau'] : null;

    // Création alors qu'une demande active existe déjà pour cet expéditeur et ce jour : fusion !
    $existanteMemeJour = $id === null ? $repo->parLieuEtDate($lieuId, $date) : null;
    if ($existanteMemeJour !== null && ($existanteMemeJour['statut'] ?? '') === 'active') {
        $exDeb = $existanteMemeJour['creneau_debut'];
        $exFin = $existanteMemeJour['creneau_fin'];
        $creneauDiff = ($creneauDebut !== null || $creneauFin !== null)
            && ($exDeb !== null || $exFin !== null)
            && ($exDeb !== $creneauDebut || $exFin !== $creneauFin);
        if ($creneauDiff && !in_array($choixCreneau, ['existant', 'nouveau'], true)) {
            Response::error('CRENEAU_CONFLIT', 'Une demande existe déjà ce jour avec un autre créneau.', 409, [
                'demande_id' => (string) $existanteMemeJour['id'],
                'creneau_existant' => ['debut' => $exDeb ? substr($exDeb, 0, 5) : null, 'fin' => $exFin ? substr($exFin, 0, 5) : null],
                'creneau_nouveau' => ['debut' => $creneauDebut ? substr($creneauDebut, 0, 5) : null, 'fin' => $creneauFin ? substr($creneauFin, 0, 5) : null],
            ]);
        }
        $codes = [];
        $serieIdFusion = $existanteMemeJour['serie_id'] !== null ? (string) $existanteMemeJour['serie_id'] : null;
        Repository::enTransaction($pdo, static function () use ($repo, $existanteMemeJour, $lieuId, $date, $creneauDebut, $creneauFin, $email, $consigne, $lignes, $choixCreneau, $repeter, &$codes, &$serieIdFusion): void {
            $deb = $choixCreneau === 'nouveau' ? $creneauDebut : ($existanteMemeJour['creneau_debut'] ?? $creneauDebut);
            $fin = $choixCreneau === 'nouveau' ? $creneauFin : ($existanteMemeJour['creneau_fin'] ?? $creneauFin);
            $emailFinal = $email ?? $existanteMemeJour['email'];
            $consigneFinal = $consigne ?? $existanteMemeJour['consigne'];
            if ($repeter && $serieIdFusion === null) {
                $jourSemaine = (int) (new \DateTimeImmutable($date))->format('N');
                $serieIdFusion = $repo->sauvegarderSerie(null, [
                    'lieu_id' => $lieuId,
                    'jour_semaine' => $jourSemaine,
                    'creneau_debut' => $deb,
                    'creneau_fin' => $fin,
                    'email' => $emailFinal,
                    'consigne' => $consigneFinal,
                    'unites' => $lignes,
                    'debut' => $date,
                ]);
            }
            $repo->mettreAJour((string) $existanteMemeJour['id'], [
                'creneau_debut' => $deb,
                'creneau_fin' => $fin,
                'email' => $emailFinal,
                'consigne' => $consigneFinal,
                'serie_id' => $serieIdFusion,
            ]);
            $codes = $repo->creerUnitesPourDemande((string) $existanteMemeJour['id'], $lieuId, $date, $lignes);
            if ($serieIdFusion !== null) {
                $repo->genererOccurrencesSeries($date, 4);
            }
        });
        Response::success([
            'id' => (string) $existanteMemeJour['id'],
            'serie_id' => $serieIdFusion,
            'fusionnee' => true,
            'message' => 'Ajouté à la demande du même jour',
            'codes' => $codes,
        ]);
    }

    // Modification avec changement de date vers une date qui a déjà une demande active : fusion avec conflit de créneau.
    $actuellePre = $id !== null ? $repo->trouver($id) : null;
    if ($id !== null && $actuellePre === null) {
        Response::error('DEMANDE_INTROUVABLE', 'Demande introuvable.', 404);
    }
    $changementDate = $actuellePre !== null && (string) $actuellePre['date'] !== $date;
    $cibleMemeJour = $changementDate ? $repo->parLieuEtDate($lieuId, $date) : null;
    if ($cibleMemeJour !== null && ($cibleMemeJour['statut'] ?? '') === 'active' && (string) $cibleMemeJour['id'] !== $id) {
        $exDeb = $cibleMemeJour['creneau_debut'];
        $exFin = $cibleMemeJour['creneau_fin'];
        $creneauDiff = ($creneauDebut !== null || $creneauFin !== null)
            && ($exDeb !== null || $exFin !== null)
            && ($exDeb !== $creneauDebut || $exFin !== $creneauFin);
        if ($creneauDiff && !in_array($choixCreneau, ['existant', 'nouveau'], true)) {
            Response::error('CRENEAU_CONFLIT', 'Une demande existe déjà ce jour avec un autre créneau.', 409, [
                'demande_id' => (string) $cibleMemeJour['id'],
                'creneau_existant' => ['debut' => $exDeb ? substr($exDeb, 0, 5) : null, 'fin' => $exFin ? substr($exFin, 0, 5) : null],
                'creneau_nouveau' => ['debut' => $creneauDebut ? substr($creneauDebut, 0, 5) : null, 'fin' => $creneauFin ? substr($creneauFin, 0, 5) : null],
            ]);
        }
        $codes = [];
        $cibleId = (string) $cibleMemeJour['id'];
        $serieIdCible = $cibleMemeJour['serie_id'] !== null ? (string) $cibleMemeJour['serie_id'] : null;
        Repository::enTransaction($pdo, static function () use ($repo, $actuellePre, $cibleMemeJour, $cibleId, $id, $lieuId, $date, $creneauDebut, $creneauFin, $email, $consigne, $lignes, $choixCreneau, $repeter, &$codes, &$serieIdCible): void {
            $deb = $choixCreneau === 'nouveau' ? $creneauDebut : ($cibleMemeJour['creneau_debut'] ?? $creneauDebut);
            $fin = $choixCreneau === 'nouveau' ? $creneauFin : ($cibleMemeJour['creneau_fin'] ?? $creneauFin);
            $emailFinal = $email ?? $cibleMemeJour['email'];
            $consigneFinal = $consigne ?? $cibleMemeJour['consigne'];
            if ($repeter && $serieIdCible === null) {
                $jourSemaine = (int) (new \DateTimeImmutable($date))->format('N');
                $serieIdCible = $repo->sauvegarderSerie(null, [
                    'lieu_id' => $lieuId,
                    'jour_semaine' => $jourSemaine,
                    'creneau_debut' => $deb,
                    'creneau_fin' => $fin,
                    'email' => $emailFinal,
                    'consigne' => $consigneFinal,
                    'unites' => $lignes,
                    'debut' => $date,
                ]);
            }
            $repo->mettreAJour($cibleId, [
                'creneau_debut' => $deb,
                'creneau_fin' => $fin,
                'email' => $emailFinal,
                'consigne' => $consigneFinal,
                'serie_id' => $serieIdCible,
            ]);
            // Déplace les unités attendues de l'ancienne demande vers la cible, puis synchronise celles du formulaire.
            $repo->deplacerUnitesAttendues($id, $cibleId, $date);
            $codes = $repo->synchroniserUnitesPourDemande($cibleId, $lieuId, $date, $lignes, 'saisie', true);
            // L'ancienne date devient annulée (important si elle appartenait à une série).
            $repo->annulerDemande($id);
            if ($serieIdCible !== null) {
                $repo->genererOccurrencesSeries($date, 4);
            }
        });
        Response::success([
            'id' => $cibleId,
            'serie_id' => $serieIdCible,
            'fusionnee' => true,
            'message' => 'Déplacé et fusionné avec la demande du ' . $date,
            'codes' => $codes,
        ]);
    }

    $demandeId = $id;
    $serieId = null;
    $codes = [];
    Repository::enTransaction($pdo, static function () use ($repo, &$demandeId, &$serieId, &$codes, $lieuId, $date, $creneauDebut, $creneauFin, $email, $consigne, $lignes, $repeter, $arreterRepetition, $portee, $actuellePre, $changementDate): void {
        $donnees = [
            'lieu_id' => $lieuId,
            'date' => $date,
            'creneau_debut' => $creneauDebut,
            'creneau_fin' => $creneauFin,
            'email' => $email,
            'consigne' => $consigne,
        ];
        if ($demandeId !== null && $actuellePre !== null) {
            $serieId = $actuellePre['serie_id'] !== null ? (string) $actuellePre['serie_id'] : null;
            $serieAvant = $serieId !== null ? $repo->trouverSerie($serieId) : null;
            $ancienJourSemaine = $serieAvant !== null ? (int) $serieAvant['jour_semaine'] : null;
            $nouveauJourSemaine = (int) (new \DateTimeImmutable($date))->format('N');
            if ($arreterRepetition && $serieId !== null) {
                $repo->arreterSerie($serieId, (string) $actuellePre['date']);
                $serieId = null;
            } elseif ($repeter) {
                if ($serieId === null || $portee === 'suivantes') {
                    $serieId = $repo->sauvegarderSerie($serieId, $donnees + ['jour_semaine' => $nouveauJourSemaine, 'unites' => $lignes, 'debut' => $date]);
                }
            }
            if ($changementDate) {
                $repo->supprimerAnnuleePourLieuDate($lieuId, $date);
                if ($actuellePre['serie_id'] !== null) {
                    // L'ancienne date d'une série devient annulée ; la nouvelle date reçoit une demande active.
                    $nouvelleId = $repo->creerOuActiver($donnees + ['serie_id' => $portee === 'suivantes' ? $serieId : null]);
                    $repo->deplacerUnitesAttendues($demandeId, $nouvelleId, $date);
                    $repo->annulerDemande($demandeId);
                    $demandeId = $nouvelleId;
                    $codes = $repo->synchroniserUnitesPourDemande($demandeId, $lieuId, $date, $lignes);
                } else {
                    $repo->mettreAJour($demandeId, $donnees + ['serie_id' => $serieId]);
                    $repo->deplacerUnitesAttendues($demandeId, $demandeId, $date);
                    $codes = $repo->synchroniserUnitesPourDemande($demandeId, $lieuId, $date, $lignes);
                }
            } else {
                $repo->mettreAJour($demandeId, $donnees + ['serie_id' => $serieId]);
                $codes = $repo->synchroniserUnitesPourDemande($demandeId, $lieuId, $date, $lignes);
            }
            if ($portee === 'suivantes' && $serieId !== null) {
                $jourChange = $ancienJourSemaine !== null && $ancienJourSemaine !== $nouveauJourSemaine;
                $depuisDate = $jourChange ? min((string) $actuellePre['date'], $date) : $date;
                $repo->mettreAJourFuturesSerie($serieId, $depuisDate, $donnees, $lignes, $jourChange, $demandeId);
            }
        } else {
            if ($repeter) {
                $jourSemaine = (int) (new \DateTimeImmutable($date))->format('N');
                $serieId = $repo->sauvegarderSerie(null, $donnees + ['jour_semaine' => $jourSemaine, 'unites' => $lignes, 'debut' => $date]);
            }
            $demandeId = $repo->creerOuActiver($donnees + ['serie_id' => $serieId]);
            $repo->supprimerUnitesAttendues($demandeId);
            $codes = $repo->creerUnitesPourDemande($demandeId, $lieuId, $date, $lignes);
        }
        if ($serieId !== null) {
            $repo->genererOccurrencesSeries($date, 4);
        }
    });

    Response::success(['id' => $demandeId, 'serie_id' => $serieId, 'codes' => $codes]);
});

$router->register('demandes.supprimer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeUuid): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $id = $demandeUuid($payload['id'] ?? null);
    if ($id === null) {
        Response::error('INVALID_ID', 'Identifiant de demande invalide.', 400);
    }
    $suivantes = !empty($payload['suivantes']);
    $pdo = $pdoDeSession($session);
    $repo = new DemandesRepository($pdo, (string) $session['entreprise_id']);
    $demande = $repo->trouver($id);
    if ($demande === null) {
        Response::error('DEMANDE_INTROUVABLE', 'Demande introuvable.', 404);
    }
    $annulee = false;
    Repository::enTransaction($pdo, static function () use ($repo, $demande, $id, $suivantes, &$annulee): void {
        $annulee = $repo->annulerDemande($id);
        if ($suivantes && !empty($demande['serie_id'])) {
            $repo->arreterSerie((string) $demande['serie_id'], (string) $demande['date']);
        }
    });
    Response::success(['id' => $id, 'annulee' => $annulee]);
});

$router->register('demandes.reprogrammer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeUuid, $demandeDate, $demandeAujourdhui): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $date = $demandeDate($payload['date'] ?? null);
    $aujourdhui = $demandeAujourdhui();
    if ($date === null || $date <= $aujourdhui) {
        Response::error('INVALID_DATE', 'Choisissez une date à partir de demain.', 400);
    }
    $uniteIds = is_array($payload['unite_ids'] ?? null) ? array_values(array_unique(array_filter(array_map($demandeUuid, $payload['unite_ids'])))) : [];
    $demandeIds = is_array($payload['demande_ids'] ?? null) ? array_values(array_unique(array_filter(array_map($demandeUuid, $payload['demande_ids'])))) : [];
    if ($uniteIds === [] && $demandeIds === []) {
        Response::error('INVALID_SELECTION', 'Sélectionnez au moins une unité ou une demande.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $unitesRepo = new UnitesRepository($pdo, $entrepriseId);
    $demandesRepo = new DemandesRepository($pdo, $entrepriseId);

    $crees = 0;
    $refus = [];
    Repository::enTransaction($pdo, static function () use ($pdo, $entrepriseId, $unitesRepo, $demandesRepo, $uniteIds, $demandeIds, $date, $aujourdhui, &$crees, &$refus): void {
        // 1. Unités sélectionnées
        foreach ($uniteIds as $uid) {
            $u = $unitesRepo->trouver($uid);
            if ($u === null) {
                continue;
            }
            $eligible = $u['statut'] === 'manquant' || ($u['statut'] === 'attendu' && $u['date'] < $aujourdhui);
            if (!$eligible || $date <= $u['date'] || $unitesRepo->parCode($date, (string) $u['code']) !== null || $unitesRepo->dejaReplanifiee((string) $u['code'], (string) $u['date'])) {
                $refus[] = (string) $u['code'];
                continue;
            }
            $sourceDemande = !empty($u['demande_id']) ? $demandesRepo->trouver((string) $u['demande_id']) : null;
            $nouvelleDemandeId = $demandesRepo->creerOuActiver([
                'lieu_id' => $u['lieu_id'],
                'date' => $date,
                'creneau_debut' => $sourceDemande['creneau_debut'] ?? null,
                'creneau_fin' => $sourceDemande['creneau_fin'] ?? null,
                'email' => $sourceDemande['email'] ?? null,
                'consigne' => $sourceDemande['consigne'] ?? null,
            ]);
            $unitesRepo->creer([
                'lieu_id' => $u['lieu_id'],
                'demande_id' => $nouvelleDemandeId,
                'date' => $date,
                'sens' => 'collecte',
                'nature' => $u['nature'],
                'code' => $u['code'],
                'libelle' => $u['libelle'],
                'poids_g' => $u['poids_g'],
                'statut' => 'attendu',
                'source' => 'saisie',
            ]);
            $crees++;
        }
        // 2. Demandes passées jamais visitées (sans unité déjà traitée)
        foreach ($demandeIds as $did) {
            $d = $demandesRepo->trouver($did);
            if ($d === null || $d['date'] >= $aujourdhui) {
                continue;
            }
            $nouvelleDemandeId = $demandesRepo->creerOuActiver([
                'lieu_id' => $d['lieu_id'],
                'date' => $date,
                'creneau_debut' => $d['creneau_debut'],
                'creneau_fin' => $d['creneau_fin'],
                'email' => $d['email'],
                'consigne' => $d['consigne'],
            ]);
            $st = $pdo->prepare("SELECT * FROM unites WHERE entreprise_id = ? AND demande_id = ? AND statut = 'attendu'");
            $st->execute([$entrepriseId, $did]);
            foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $u) {
                if ($unitesRepo->parCode($date, (string) $u['code']) !== null || $unitesRepo->dejaReplanifiee((string) $u['code'], (string) $u['date'])) {
                    continue;
                }
                $unitesRepo->creer([
                    'lieu_id' => $u['lieu_id'],
                    'demande_id' => $nouvelleDemandeId,
                    'date' => $date,
                    'sens' => 'collecte',
                    'nature' => $u['nature'],
                    'code' => $u['code'],
                    'libelle' => $u['libelle'],
                    'poids_g' => $u['poids_g'],
                    'statut' => 'attendu',
                    'source' => 'saisie',
                ]);
                $crees++;
            }
        }
    });

    Response::success(['crees' => $crees, 'refus' => $refus, 'date' => $date]);
});

$router->register('demandes.modele', static function (Request $request) use ($sessionOuRefusee): void {
    $sessionOuRefusee(['admin', 'dispatcher']);
    $table = [
        ['Expéditeur', 'Adresse', 'Contenu', 'Poids (kg)', 'Code', 'Créneau début', 'Créneau fin', 'E-mail', 'Consigne'],
        ['Atelier Valois', '14 rue des Archives, 75004 Paris', 'Carton pièces détachées', '12,5', '', '09:00', '11:30', 'expeditions@valois.fr', 'Sonner au portail bleu'],
    ];
    try {
        $octets = (new ScheduleFileService())->buildXlsx($table);
    } catch (\RuntimeException $erreur) {
        Response::error('EXCEL_UNAVAILABLE', $erreur->getMessage(), 422);
    }
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Length: ' . strlen($octets));
    header('Content-Disposition: attachment; filename="modele-collectes.xlsx"');
    header('Cache-Control: private, no-store');
    echo $octets;
    exit;
}, ['GET']);

$router->register('demandes.importer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeDate, $demandeHeure, $demandeAujourdhui): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $date = $demandeDate($payload['date'] ?? null) ?? $demandeAujourdhui();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $lieuxRepo = new LieuxRepository($pdo, $entrepriseId);
    $demandesRepo = new DemandesRepository($pdo, $entrepriseId);

    $parNom = [];
    foreach ($lieuxRepo->list() as $l) {
        $parNom[mb_strtolower(trim((string) $l['nom']), 'UTF-8')] = $l;
    }

    $lignes = is_array($payload['lignes'] ?? null) ? $payload['lignes'] : null;
    if ($lignes === null && is_string($payload['data'] ?? null) && $payload['data'] !== '') {
        $filename = is_string($payload['filename'] ?? null) ? basename($payload['filename']) : 'demandes.csv';
        $bytes = base64_decode($payload['data'], true);
        if ($bytes === false) {
            Response::error('INVALID_FILE', 'Fichier illisible.', 400);
        }
        try {
            $table = (new ScheduleFileService())->parseTable($filename, $bytes, ScheduleFileService::MAX_BYTES);
        } catch (\RuntimeException $e) {
            Response::error('EXCEL_UNAVAILABLE', $e->getMessage(), 422);
        } catch (\InvalidArgumentException $e) {
            Response::error('INVALID_IMPORT', $e->getMessage(), 400);
        }
        if (count($table) < 2) {
            Response::error('INVALID_IMPORT', 'Le fichier ne contient aucune ligne à importer.', 400);
        }
        $normEntete = static function (string $h): string {
            $s = mb_strtolower(trim($h), 'UTF-8');
            $s = strtr($s, ['é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e', 'à' => 'a', 'â' => 'a', 'ù' => 'u', 'û' => 'u', 'î' => 'i', 'ï' => 'i', 'ô' => 'o', 'ç' => 'c']);

            return (string) preg_replace('/[^a-z0-9]+/', '', $s);
        };
        $mapAlias = [
            'expediteur' => 'expediteur', 'nom' => 'expediteur', 'client' => 'expediteur',
            'adresse' => 'adresse',
            'contenu' => 'contenu', 'libelle' => 'contenu', 'description' => 'contenu',
            'poidskg' => 'poids_kg', 'poids' => 'poids_kg',
            'code' => 'code', 'etiquette' => 'code', 'reference' => 'code',
            'creneaudebut' => 'creneau_debut', 'debut' => 'creneau_debut',
            'creneaufin' => 'creneau_fin', 'fin' => 'creneau_fin',
            'email' => 'email', 'mail' => 'email', 'courriel' => 'email',
            'consigne' => 'consigne', 'note' => 'consigne', 'informations' => 'consigne', 'instructions' => 'consigne',
        ];
        $colonnes = [];
        foreach ($table[0] as $colIdx => $entete) {
            $cle = $normEntete((string) $entete);
            if (isset($mapAlias[$cle])) {
                $colonnes[$mapAlias[$cle]] = $colIdx;
            }
        }
        if (!isset($colonnes['expediteur'])) {
            Response::error('INVALID_IMPORT', 'Colonne « Expéditeur » introuvable dans l’en-tête.', 400);
        }
        $lignes = [];
        foreach (array_slice($table, 1) as $row) {
            $vide = true;
            foreach ($row as $cell) {
                if (trim((string) $cell) !== '') {
                    $vide = false;
                    break;
                }
            }
            if ($vide) {
                continue;
            }
            $val = static fn (string $champ): string => isset($colonnes[$champ]) ? trim((string) ($row[$colonnes[$champ]] ?? '')) : '';
            $lignes[] = [
                'expediteur' => $val('expediteur'),
                'adresse' => $val('adresse'),
                'contenu' => $val('contenu'),
                'poids_kg' => $val('poids_kg'),
                'code' => $val('code'),
                'creneau_debut' => $val('creneau_debut'),
                'creneau_fin' => $val('creneau_fin'),
                'email' => $val('email'),
                'consigne' => $val('consigne'),
            ];
        }
        if (!empty($payload['analyser'])) {
            Response::success([
                'lignes' => $lignes,
                'lieux_connus' => array_keys($parNom),
            ]);
        }
    }

    if (!is_array($lignes) || $lignes === [] || count($lignes) > 1000) {
        Response::error('INVALID_IMPORT', 'Fournissez entre 1 et 1 000 lignes à importer.', 400);
    }

    $unitesRepo = new UnitesRepository($pdo, $entrepriseId);
    $importees = 0;
    $demandesCreees = 0;
    $erreurs = [];
    Repository::enTransaction($pdo, static function () use ($lignes, $parNom, $lieuxRepo, $demandesRepo, $unitesRepo, $date, $demandeHeure, &$importees, &$demandesCreees, &$erreurs): void {
        $demandesVues = [];
        foreach ($lignes as $idx => $raw) {
            if (!is_array($raw)) {
                continue;
            }
            $nom = is_string($raw['expediteur'] ?? null) ? trim($raw['expediteur']) : '';
            $adresse = is_string($raw['adresse'] ?? null) ? trim($raw['adresse']) : '';
            if ($nom === '') {
                $erreurs[] = 'Ligne ' . ($idx + 2) . ' : expéditeur manquant.';
                continue;
            }
            $cle = mb_strtolower($nom, 'UTF-8');
            if (isset($parNom[$cle])) {
                $lieuId = (string) $parNom[$cle]['id'];
            } else {
                if ($adresse === '') {
                    $erreurs[] = 'Ligne ' . ($idx + 2) . ' : adresse manquante pour ' . $nom . '.';
                    continue;
                }
                $lat = filter_var($raw['lat'] ?? null, FILTER_VALIDATE_FLOAT);
                $lng = filter_var($raw['lng'] ?? null, FILTER_VALIDATE_FLOAT);
                if ($lat === false || $lng === false || !is_finite($lat) || !is_finite($lng)
                    || $lat < -90.0 || $lat > 90.0 || $lng < -180.0 || $lng > 180.0
                    || (abs($lat) < 0.0001 && abs($lng) < 0.0001)
                ) {
                    $erreurs[] = 'Ligne ' . ($idx + 2) . ' : adresse introuvable pour ' . $nom . '.';
                    continue;
                }
                $lieuId = Repository::uuid();
                $lieuxRepo->save([
                    'id' => $lieuId,
                    'nom' => mb_substr($nom, 0, 120),
                    'adresse' => mb_substr($adresse, 0, 255),
                    'lat' => (float) $lat,
                    'lng' => (float) $lng,
                    'type' => 'magasin',
                    'email' => is_string($raw['email'] ?? null) && filter_var(trim($raw['email']), FILTER_VALIDATE_EMAIL) !== false ? trim($raw['email']) : null,
                ]);
                $parNom[$cle] = ['id' => $lieuId];
            }

            $code = is_string($raw['code'] ?? null) && trim($raw['code']) !== '' ? mb_substr(trim($raw['code']), 0, 64) : null;
            if ($code !== null) {
                $codeNorm = CodeCollecte::normaliser($code);
                if ($codeNorm !== '' && $unitesRepo->parCode($date, $codeNorm) !== null) {
                    $erreurs[] = 'Ligne ' . ($idx + 2) . ' : code d’étiquette déjà utilisé (' . $codeNorm . ').';
                    continue;
                }
                $code = $codeNorm !== '' ? $codeNorm : null;
            }

            $creneauDebut = $demandeHeure($raw['creneau_debut'] ?? null);
            $creneauFin = $demandeHeure($raw['creneau_fin'] ?? null);
            if ($creneauDebut !== null && $creneauFin !== null && $creneauFin <= $creneauDebut) {
                $creneauDebut = null;
                $creneauFin = null;
            }
            $email = is_string($raw['email'] ?? null) && filter_var(trim($raw['email']), FILTER_VALIDATE_EMAIL) !== false ? trim($raw['email']) : null;
            $consigne = is_string($raw['consigne'] ?? null) && trim($raw['consigne']) !== '' ? mb_substr(trim($raw['consigne']), 0, 200) : null;

            $demandeId = $demandesRepo->creerOuActiver([
                'lieu_id' => $lieuId,
                'date' => $date,
                'creneau_debut' => $creneauDebut,
                'creneau_fin' => $creneauFin,
                'email' => $email,
                'consigne' => $consigne,
            ]);
            if (!isset($demandesVues[$demandeId])) {
                $demandesVues[$demandeId] = true;
                $demandesCreees++;
            }

            $poidsG = null;
            $pBrut = str_replace(',', '.', trim((string) ($raw['poids_kg'] ?? '')));
            if ($pBrut !== '' && is_numeric($pBrut) && (float) $pBrut >= 0) {
                $poidsG = min(100000000, (int) round((float) $pBrut * 1000));
            }
            $contenu = is_string($raw['contenu'] ?? null) && trim($raw['contenu']) !== '' ? mb_substr(trim($raw['contenu']), 0, 160) : null;
            $demandesRepo->creerUnitesPourDemande($demandeId, $lieuId, $date, [
                ['contenu' => $contenu, 'nombre' => 1, 'poids_g' => $poidsG, 'code' => $code],
            ], 'import');
            $importees++;
        }
    });

    Response::success(['importees' => $importees, 'demandes' => $demandesCreees, 'erreurs' => array_slice($erreurs, 0, 20)]);
});

// --------------------------------------------------------------- bordereaux ---

$bordereauAutorise = static function (\PDO $pdo, array $session, ?string $bordereauId, ?string $livraisonId): array {
    $entrepriseId = (string) $session['entreprise_id'];
    $repo = new BordereauxRepository($pdo, $entrepriseId);
    $b = $bordereauId !== null ? $repo->trouver($bordereauId) : ($livraisonId !== null ? $repo->parLivraison($livraisonId) : null);
    if ($b === null) {
        Response::error('BORDEREAU_NOT_FOUND', 'Bordereau introuvable.', 404);
    }
    if ((string) $session['utilisateur']['role'] === 'chauffeur') {
        $st = $pdo->prepare(
            'SELECT t.chauffeur_id FROM livraisons l
             JOIN arrets a ON a.id = l.arret_id AND a.entreprise_id = l.entreprise_id
             JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
             WHERE l.entreprise_id = ? AND l.id = ?'
        );
        $st->execute([$entrepriseId, $b['livraison_id']]);
        if ((string) $st->fetchColumn() !== (string) $session['utilisateur']['id']) {
            Response::error('FORBIDDEN', 'Accès refusé à ce bordereau.', 403);
        }
    }

    return $b;
};

$router->register('bordereaux.detail', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeUuid, $bordereauAutorise): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $p = $request->json();
    $pdo = $pdoDeSession($session);
    $b = $bordereauAutorise($pdo, $session, $demandeUuid($p['id'] ?? null), $demandeUuid($p['livraison_id'] ?? null));
    $donnees = (new BordereauService($pdo, (string) $session['entreprise_id']))->donneesParLivraison((string) $b['livraison_id']);
    if ($donnees === null) {
        Response::error('BORDEREAU_NOT_FOUND', 'Bordereau introuvable.', 404);
    }
    unset($donnees['signature_fichier'], $donnees['photos']);
    Response::success(['bordereau' => $donnees]);
});

$router->register('bordereaux.pdf', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeUuid, $bordereauAutorise): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $id = $demandeUuid($request->query('id') ?? ($request->json()['id'] ?? null));
    $livId = $demandeUuid($request->query('livraison_id') ?? ($request->json()['livraison_id'] ?? null));
    $pdo = $pdoDeSession($session);
    $b = $bordereauAutorise($pdo, $session, $id, $livId);
    $donnees = (new BordereauService($pdo, (string) $session['entreprise_id']))->donneesParLivraison((string) $b['livraison_id']);
    if ($donnees === null) {
        Response::error('BORDEREAU_NOT_FOUND', 'Bordereau introuvable.', 404);
    }
    $pdf = BordereauPdf::generer($donnees);
    header('Content-Type: application/pdf');
    header('Content-Length: ' . strlen($pdf));
    header('Content-Disposition: inline; filename="bordereau-' . preg_replace('/[^A-Za-z0-9_-]/', '', (string) $donnees['numero']) . '.pdf"');
    header('Cache-Control: private, no-store');
    echo $pdf;
    exit;
}, ['GET']);

$router->register('bordereaux.envoyer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeUuid, $bordereauAutorise): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $p = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $b = $bordereauAutorise($pdo, $session, $demandeUuid($p['id'] ?? null), $demandeUuid($p['livraison_id'] ?? null));

    $email = is_string($p['email'] ?? null) && trim($p['email']) !== '' ? trim($p['email']) : (string) ($b['email'] ?? '');
    if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        Response::error('INVALID_EMAIL', 'Saisissez une adresse e-mail valide.', 400);
    }

    // Limite : 5 envois par bordereau et par heure.
    $limiter = new RateLimiter(dirname(__DIR__, 3) . '/storage/cache/rate_limits', 3600);
    if (!$limiter->allows('bordereau.envoyer', $entrepriseId . ':' . $b['id'], 5)) {
        Response::error('RATE_LIMITED', 'Trop d’envois pour ce bordereau (5 par heure maximum).', 429);
    }

    $ok = (new BordereauService($pdo, $entrepriseId))->envoyerManuellement((string) $b['id'], $email);
    if (!$ok) {
        Response::error('MAIL_FAILED', 'L’envoi de l’e-mail a échoué. Réessayez plus tard.', 502);
    }
    $maj = (new BordereauxRepository($pdo, $entrepriseId))->trouver((string) $b['id']);
    Response::success([
        'id' => (string) $b['id'],
        'email' => $maj['email'] ?? $email,
        'envoye_le' => $maj['envoye_le'] ?? date('Y-m-d H:i:s'),
    ]);
});

// --------------------------------------------------------------- écarts dépôt ---

$router->register('ecarts.retrouver', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $demandeUuid): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $p = $request->json();
    $id = $demandeUuid($p['id'] ?? null);
    if ($id === null) {
        Response::error('INVALID_ID', 'Identifiant d’écart invalide.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $repo = SignalementsRepository::pourTournee($pdo, $entrepriseId, SignalementsRepository::FAMILLE_ECARTS);
    $s = $repo->trouver($id);
    if ($s === null || !$repo->deLaFamille($s)) {
        Response::error('REPORT_NOT_FOUND', 'Écart introuvable.', 404);
    }
    if ((string) $s['statut'] === 'clos') {
        Response::error('REPORT_CLOSED', 'Cet écart est déjà clos.', 409);
    }
    $auteur = (string) ($session['utilisateur']['nom'] ?? '');
    $codes = json_decode((string) ($s['bacs'] ?? '[]'), true);
    $codes = is_array($codes) ? array_values(array_filter(array_map('strval', $codes))) : [];

    Repository::enTransaction($pdo, static function () use ($pdo, $entrepriseId, $repo, $s, $id, $auteur, $codes): void {
        if ($codes !== [] && !empty($s['tournee_id'])) {
            $marques = implode(', ', array_fill(0, count($codes), '?'));
            $pdo->prepare(
                "UPDATE unites SET depot_etat = 'decharge', depot_le = NOW()
                 WHERE entreprise_id = ? AND tournee_id = ? AND sens = 'collecte' AND code IN ($marques)"
            )->execute([$entrepriseId, $s['tournee_id'], ...$codes]);
        }
        $repo->ajouterSuivi($id, 'retrouve', $auteur !== '' ? $auteur : null, 'Unité retrouvée');
        $repo->clore($id, 'Unité retrouvée', $auteur);
    });

    Response::success(['id' => $id, 'statut' => 'clos', 'suite' => 'Unité retrouvée']);
});
