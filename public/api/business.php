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
 * V1.2 M3 — API métier : lieux, tournées types, planning, tournées,
 * synchronisation, historique, comptes, réglages d'entreprise.
 * Inclus par public/api/index.php ; attend $router, $buildAuth et $request.
 * Le contrôle des rôles est la table Roles::ACTIONS, appliquée par la garde.
 */

/** Session valide, avec le rôle exigé (sinon 403) et l'entreprise de la session. */
$sessionOuRefusee = static function (array $roles = []) use ($buildAuth, $request): array {
    $auth = $buildAuth();
    if ($auth === null) {
        Response::error('NO_DATABASE', 'Le serveur n’est pas configuré pour les comptes.', 503);
    }
    $session = authentifie($auth, $request);
    if ($roles !== [] && !in_array((string) $session['utilisateur']['role'], $roles, true)) {
        Response::error('FORBIDDEN', 'Action réservée à votre responsable.', 403);
    }

    return $session;
};

/** PDO de l'entreprise de la session (requêtes préparées uniquement). */
$pdoDeSession = static function (array $session): \PDO {
    $pdo = Database::get(Config::all());

    return $pdo;
};

/** Mot de passe temporaire de 12 caractères, sans caractères ambigus. */
$motDePasseTemporaire = static function (): string {
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    $out = '';
    for ($i = 0; $i < 12; $i++) {
        $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }

    return $out;
};

/** Lieu au format téléphone (durée apprise incluse). */
/** R : contact d'un lieu (téléphone, e-mail, informations), facultatif, contrôlé côté serveur. */
$contactDe = static function (array $raw): array {
    $telephone = is_string($raw['telephone'] ?? null) ? trim((string) $raw['telephone']) : '';
    $email = is_string($raw['email'] ?? null) ? trim((string) $raw['email']) : '';
    $informations = is_string($raw['informations'] ?? null) ? trim((string) $raw['informations']) : '';
    if (mb_strlen($telephone) > 40) {
        throw new InvalidArgumentException('Le téléphone ne doit pas dépasser 40 caractères.');
    }
    if (mb_strlen($email) > 120 || ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) === false)) {
        throw new InvalidArgumentException('L’adresse e-mail est invalide.');
    }
    if (mb_strlen($informations) > 500) {
        throw new InvalidArgumentException('Les informations ne doivent pas dépasser 500 caractères.');
    }

    return [
        'telephone' => $telephone !== '' ? $telephone : null,
        'email' => $email !== '' ? $email : null,
        'informations' => $informations !== '' ? $informations : null,
    ];
};

$lieuPublic = static function (array $row): array {
    return [
        'id' => (string) $row['id'],
        'nom' => (string) $row['nom'],
        'telephone' => $row['telephone'] ?? null,
        'email' => $row['email'] ?? null,
        'informations' => $row['informations'] ?? null,
        'adresse' => $row['adresse'],
        'lat' => (float) $row['lat'],
        'lng' => (float) $row['lng'],
        'type' => (string) $row['type'],
        'enseigne' => $row['enseigne'],
        'creneau_debut' => $row['creneau_debut'] !== null ? substr((string) $row['creneau_debut'], 0, 5) : null,
        'creneau_fin' => $row['creneau_fin'] !== null ? substr((string) $row['creneau_fin'], 0, 5) : null,
        'duree_apprise_min' => $row['duree_apprise_min'] !== null ? (int) $row['duree_apprise_min'] : null,
        'favori' => (bool) $row['favori'],
    ];
};

// ---------------------------------------------------------------- lieux ---

$router->register('places.list', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    Response::success(['places' => array_map($lieuPublic, $lieux->list())]);
});

$router->register('places.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic, $contactDe): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $raw = $payload['place'] ?? null;
    if (!is_array($raw) || !is_string($raw['nom'] ?? null) || trim((string) $raw['nom']) === '') {
        Response::error('INVALID_PLACE', 'Le lieu doit avoir un nom.', 400);
    }
    try {
        $nom = Validator::text($raw['nom'], 'Le nom', 60);
        $lat = Validator::latitude($raw['lat'] ?? null, 'Latitude');
        $lng = Validator::longitude($raw['lng'] ?? null, 'Longitude');
        $contact = $contactDe($raw);
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_PLACE', $error->getMessage(), 400);
    }
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $id = $lieux->save([
        'id' => is_string($raw['id'] ?? null) ? $raw['id'] : null,
        'nom' => $nom,
        ...$contact,
        'adresse' => is_string($raw['adresse'] ?? null) ? trim((string) $raw['adresse']) : null,
        'lat' => $lat,
        'lng' => $lng,
        'type' => (($raw['type'] ?? null) === 'boutique') ? 'boutique' : 'magasin',
        'enseigne' => is_string($raw['enseigne'] ?? null) ? $raw['enseigne'] : null,
        'creneau_debut' => is_string($raw['creneau_debut'] ?? null) ? $raw['creneau_debut'] : null,
        'creneau_fin' => is_string($raw['creneau_fin'] ?? null) ? $raw['creneau_fin'] : null,
        'favori' => !empty($raw['favori']),
    ]);
    $saved = $lieux->find($id);
    Response::success(['place' => $saved === null ? null : $lieuPublic($saved)]);
});

$router->register('places.archive', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    if ($id === '') {
        Response::error('INVALID_PLACE', 'Lieu inconnu.', 400);
    }
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    if ($lieux->find($id) === null) {
        Response::error('PLACE_NOT_FOUND', 'Lieu inconnu.', 404);
    }
    $lieux->archive($id);
    Response::success(['archived' => true]);
});

// -------------------------------------------------------- tournées types ---

// V1.2 M6 : reprise des données du téléphone (admin, dispatcher) : lieux, tournées types, historique.
// Le domicile n'est jamais lu ici. Rejouer l'import ne crée pas de doublon : un lieu voisin de même nom
// est seulement rapproché (50 m), une tournée type ou une tournée déjà présente (même UUID) est ignorée.
$router->register('migration.import_device', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $contactDe): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $corps = $request->json();
    $lieuxRecus = $corps['places'] ?? [];
    $typesRecus = $corps['tourTypes'] ?? [];
    $toursRecus = $corps['tours'] ?? [];
    if (!is_array($lieuxRecus) || count($lieuxRecus) > 500 || !is_array($typesRecus) || count($typesRecus) > 100
        || !is_array($toursRecus) || count($toursRecus) > 200) {
        Response::error('INVALID_IMPORT', 'L\'import accepte 500 lieux, 100 tournées types et 200 tournées au maximum.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entreprise = (string) $session['entreprise_id'];
    $utilisateurId = (string) $session['utilisateur']['id'];
    $lieux = new LieuxRepository($pdo, $entreprise);
    $types = new TourneesTypesRepository($pdo, $entreprise);
    $tournees = new TourneesRepository($pdo, $entreprise);
    $arrets = new ArretsRepository($pdo, $entreprise);
    $pauses = new PausesRepository($pdo, $entreprise);

    $ignores = 0;
    $rapproches = 0;
    $lieuxAjoutes = 0;
    $typesAjoutes = 0;
    $toursAjoutes = 0;
    $correspondance = [];       // identifiant de lieu côté téléphone => identifiant serveur
    $typesCorrespondance = [];  // identifiant de tournée type côté téléphone => identifiant serveur

    // Identifiant UUID : celui du téléphone s'il en est un, sinon un UUID dérivé stable (rejeu identique).
    $uuidDe = static function (mixed $brut, string $source): string {
        if (is_string($brut) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $brut) === 1) {
            return strtolower($brut);
        }
        $h = md5($source);

        return sprintf('%s-%s-%s-%s-%s', substr($h, 0, 8), substr($h, 8, 4), substr($h, 12, 4), substr($h, 16, 4), substr($h, 20, 12));
    };
    $dateHeure = static function (mixed $iso): ?string {
        if (!is_string($iso) || $iso === '') {
            return null;
        }
        try {
            // V1.3 : les ISO « Z » du téléphone sont convertis en heure de l'appli.
            return (new \DateTimeImmutable($iso))
                ->setTimezone(new \DateTimeZone(date_default_timezone_get()))
                ->format('Y-m-d H:i:s');
        } catch (\Exception) {
            return null;
        }
    };
    $secondes = static fn (mixed $valeur): ?int => is_numeric($valeur) ? max(0, (int) round((float) $valeur)) : null;
    $texte = static fn (mixed $valeur, int $max): ?string => is_string($valeur) && trim($valeur) !== ''
        ? mb_substr(trim($valeur), 0, $max)
        : null;
    $enseignes = ['carrefour-city', 'franprix', 'monoprix', 'intermarche', 'g20', 'auchan', 'autre'];
    // Rapproche un lieu voisin (50 m, même nom ou adresse) ou le crée : renvoie [identifiant, créé ?].
    $lieuImporte = static function (LieuxRepository $lieux, array $champs): array {
        $proche = $lieux->findProche((float) $champs['lat'], (float) $champs['lng'], $champs['nom'], $champs['adresse']);
        if ($proche !== null) {
            return [(string) $proche['id'], false];
        }

        return [$lieux->save(['id' => null, ...$champs]), true];
    };

    foreach (array_values($lieuxRecus) as $raw) {
        if (!is_array($raw)) {
            $ignores++;
            continue;
        }
        try {
            $champs = [
                'nom' => Validator::text((string) ($raw['nom'] ?? ''), 'Le nom', 60),
                ...$contactDe($raw),
                'adresse' => is_string($raw['adresse'] ?? null) ? trim((string) $raw['adresse']) : null,
                'lat' => Validator::latitude($raw['lat'] ?? null, 'Latitude'),
                'lng' => Validator::longitude($raw['lng'] ?? null, 'Longitude'),
                'type' => (($raw['type'] ?? null) === 'boutique') ? 'boutique' : 'magasin',
                'enseigne' => in_array($raw['enseigne'] ?? null, $enseignes, true) ? $raw['enseigne'] : null,
                'creneau_debut' => is_string($raw['creneau_debut'] ?? null) ? $raw['creneau_debut'] : null,
                'creneau_fin' => is_string($raw['creneau_fin'] ?? null) ? $raw['creneau_fin'] : null,
                'favori' => !empty($raw['favori']),
            ];
        } catch (InvalidArgumentException) {
            $ignores++;
            continue;
        }
        [$id, $cree] = $lieuImporte($lieux, $champs);
        $cree ? $lieuxAjoutes++ : $rapproches++;
        if (is_string($raw['id'] ?? null)) {
            $correspondance[$raw['id']] = $id;
        }
    }

    foreach (array_values($typesRecus) as $raw) {
        if (!is_array($raw) || !is_string($raw['id'] ?? null) || $raw['id'] === '') {
            $ignores++;
            continue;
        }
        $id = $uuidDe($raw['id'], 'tournee-type:' . $raw['id']);
        if ($types->find($id) !== null) {
            $typesCorrespondance[$raw['id']] = $id;
            continue;
        }
        $nom = $texte($raw['name'] ?? $raw['nom'] ?? null, 120);
        if ($nom === null) {
            $ignores++;
            continue;
        }
        // Ordre des lieux conservé ; les lieux archivés suivent, marqués archive.
        $ordre = [];
        $vus = [];
        foreach ([['placeIds', false], ['archivedPlaceIds', true]] as [$cle, $archive]) {
            foreach (is_array($raw[$cle] ?? null) ? $raw[$cle] : [] as $placeId) {
                $serveur = is_string($placeId) ? ($correspondance[$placeId] ?? null) : null;
                if ($serveur === null || isset($vus[$serveur])) {
                    continue;
                }
                $vus[$serveur] = true;
                $ordre[] = ['id' => $serveur, 'archive' => $archive];
            }
        }
        try {
            $pdo->beginTransaction();
            $types->create($id, $nom);
            $types->replaceLieux($id, $ordre);
            $pdo->commit();
        } catch (\PDOException) {
            $pdo->rollBack();
            $ignores++;
            continue;
        }
        $typesCorrespondance[$raw['id']] = $id;
        $typesAjoutes++;
    }

    foreach (array_values($toursRecus) as $raw) {
        if (!is_array($raw) || !is_string($raw['id'] ?? null) || $raw['id'] === '') {
            $ignores++;
            continue;
        }
        $id = $uuidDe($raw['id'], 'tournee:' . $raw['id']);
        $date = is_string($raw['date'] ?? null) ? $raw['date'] : '';
        $stops = is_array($raw['stops'] ?? null) ? array_values($raw['stops']) : null;
        $dateValide = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        if ($dateValide === false || $dateValide->format('Y-m-d') !== $date || $stops === null || count($stops) > 25) {
            $ignores++;
            continue;
        }
        if ($tournees->find($id) !== null) {
            continue;
        }

        // Lieux des arrêts : lieu du carnet, sinon rapproché ou créé à partir de l'arrêt.
        $lieuxDesArrets = [];
        $valide = true;
        foreach ($stops as $arret) {
            if (!is_array($arret)) {
                $valide = false;
                break;
            }
            $placeId = is_string($arret['placeId'] ?? null) ? $arret['placeId'] : null;
            if ($placeId !== null && isset($correspondance[$placeId])) {
                $lieuxDesArrets[] = $correspondance[$placeId];
                continue;
            }
            try {
                $champs = [
                    'nom' => $texte($arret['nom'] ?? null, 60) ?? $texte($arret['label'] ?? null, 60) ?? 'Point',
                    ...$contactDe($arret),
                    'adresse' => $texte($arret['label'] ?? null, 255),
                    'lat' => Validator::latitude($arret['lat'] ?? null, 'Latitude'),
                    'lng' => Validator::longitude($arret['lon'] ?? $arret['lng'] ?? null, 'Longitude'),
                    'type' => (($arret['type'] ?? null) === 'boutique') ? 'boutique' : 'magasin',
                    'enseigne' => in_array($arret['enseigne'] ?? null, $enseignes, true) ? $arret['enseigne'] : null,
                    'creneau_debut' => null,
                    'creneau_fin' => null,
                    'favori' => false,
                ];
            } catch (InvalidArgumentException) {
                $valide = false;
                break;
            }
            [$lieuId, $cree] = $lieuImporte($lieux, $champs);
            $cree ? $lieuxAjoutes++ : $rapproches++;
            $lieuxDesArrets[] = $lieuId;
        }
        if (!$valide) {
            $ignores++;
            continue;
        }

        $totaux = is_array($raw['totals'] ?? null) ? $raw['totals'] : [];
        $temps = [
            'depart_reel' => $dateHeure($raw['startedAt'] ?? null),
            'fin_reelle' => $dateHeure($raw['endedAt'] ?? null),
            'conduite_s' => $secondes($totaux['drivingS'] ?? null),
            'sur_place_s' => $secondes($totaux['onSiteS'] ?? null),
            'pauses_s' => $secondes($totaux['pauseS'] ?? null) ?? 0,
        ];
        $typeId = is_string($raw['tourTypeId'] ?? null) ? ($typesCorrespondance[$raw['tourTypeId']] ?? null) : null;
        $typeNom = $texte($raw['tourTypeName'] ?? null, 120);

        // Une tournée s'importe entière ou pas du tout (transaction).
        try {
            $pdo->beginTransaction();
            $importee = $tournees->importer($id, $date, $utilisateurId, $typeId, $typeNom, $temps);
            if ($importee) {
                foreach ($stops as $position => $arret) {
                    $statut = match ($arret['status'] ?? null) {
                        'done' => 'fait',
                        'failed' => 'echec',
                        'skipped' => 'saute',
                        default => 'prevu',
                    };
                    $arretId = $uuidDe($arret['id'] ?? null, $id . '-arret-' . $position);
                    $arrets->upsert($id, $arretId, $lieuxDesArrets[$position], $position);
                    $pos = is_array($arret['arrivedPos'] ?? null) ? $arret['arrivedPos'] : [];
                    $arrets->maj($id, $arretId, [
                        'statut' => $statut,
                        'arrivee_reelle' => $dateHeure($arret['arrivedAt'] ?? null),
                        'arrivee_lat' => is_numeric($pos['lat'] ?? null) ? (float) $pos['lat'] : null,
                        'arrivee_lng' => is_numeric($pos['lon'] ?? null) ? (float) $pos['lon'] : null,
                        'fin_sur_place' => $dateHeure($arret['doneAt'] ?? $arret['failedAt'] ?? $arret['skippedAt'] ?? null),
                        'duree_s' => $secondes($arret['serviceS'] ?? null),
                        'motif_echec' => $texte($arret['failReason'] ?? null, 120),
                    ]);
                }
                $historique = is_array($raw['pauses']['history'] ?? null) ? array_values($raw['pauses']['history']) : [];
                foreach ($historique as $index => $pause) {
                    $debut = is_array($pause) ? $dateHeure($pause['startedAt'] ?? null) : null;
                    if ($debut === null) {
                        continue;
                    }
                    $pauseId = $uuidDe(null, $id . '-pause-' . $index);
                    $motif = match ($pause['reason'] ?? null) {
                        'Déjeuner' => 'dejeuner',
                        'Essence' => 'essence',
                        default => 'autre',
                    };
                    $pauses->upsert($id, $pauseId, $motif, $debut);
                    $fin = $dateHeure($pause['endedAt'] ?? null);
                    if ($fin !== null) {
                        $pauses->setFin($id, $pauseId, $fin, $secondes($pause['durationS'] ?? null) ?? 0);
                    }
                }
            }
            $pdo->commit();
        } catch (\PDOException) {
            $pdo->rollBack();
            $ignores++;
            continue;
        }
        if ($importee) {
            $toursAjoutes++;
        }
    }

    Response::success([
        'lieux' => $lieuxAjoutes,
        'tourneesTypes' => $typesAjoutes,
        'tournees' => $toursAjoutes,
        'rapproches' => $rapproches,
        'ignores' => $ignores,
    ]);
});

$router->register('tourtypes.list', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $tourtypes = new TourneesTypesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $list = [];
    foreach ($tourtypes->list() as $row) {
        $avecLieux = $tourtypes->findAvecLieux((string) $row['id']);
        $list[] = [
            'id' => (string) $row['id'],
            'nom' => (string) $row['nom'],
            'places' => array_map($lieuPublic, $avecLieux['lieux'] ?? []),
        ];
    }
    Response::success(['tourtypes' => $list]);
});

$router->register('tourtypes.stats', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $service = new TourTypeStatsService($pdoDeSession($session));
    Response::success(['stats' => $service->calculer((string) $session['entreprise_id'])]);
});

$router->register('tourtypes.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic, $contactDe): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $raw = $payload['tourtype'] ?? null;
    $nom = is_string($raw['nom'] ?? null) ? trim((string) $raw['nom']) : '';
    if (!is_array($raw) || $nom === '') {
        Response::error('INVALID_TOURTYPE', 'La tournée type doit avoir un nom.', 400);
    }
    $pdo = $pdoDeSession($session);
    $lieux = new LieuxRepository($pdo, (string) $session['entreprise_id']);
    $tourtypes = new TourneesTypesRepository($pdo, (string) $session['entreprise_id']);
    $id = is_string($raw['id'] ?? null) ? (string) $raw['id'] : Repository::uuid();
    if ($tourtypes->find($id) === null) {
        $tourtypes->create($id, $nom);
    } else {
        $tourtypes->rename($id, $nom);
    }
    $ordre = [];
    foreach (is_array($raw['places'] ?? null) ? array_values($raw['places']) : [] as $index => $place) {
        if (!is_array($place)) {
            continue;
        }
        $placeId = is_string($place['id'] ?? null) ? (string) $place['id'] : null;
        if ($placeId === null || $lieux->find($placeId) === null) {
            // Lieu envoyé sans identifiant serveur : création ou rapprochement 50 m.
            try {
                $contact = $contactDe($place);
            } catch (InvalidArgumentException $error) {
                Response::error('INVALID_PLACE', $error->getMessage(), 400);
            }
            $nomLieu = trim((string) ($place['nom'] ?? ''));
            if ($nomLieu === '') {
                $nomLieu = trim((string) ($place['adresse'] ?? '')) ?: 'Point';
            }
            $placeId = $lieux->save([
                'id' => $placeId,
                'nom' => mb_substr($nomLieu, 0, 60),
                ...$contact,
                'adresse' => $place['adresse'] ?? null,
                'lat' => (float) ($place['lat'] ?? 0),
                'lng' => (float) ($place['lng'] ?? 0),
                'type' => (($place['type'] ?? null) === 'boutique') ? 'boutique' : 'magasin',
                'enseigne' => $place['enseigne'] ?? null,
                'creneau_debut' => $place['creneau_debut'] ?? null,
                'creneau_fin' => $place['creneau_fin'] ?? null,
            ]);
        }
        $ordre[] = ['id' => $placeId, 'archive' => !empty($place['archive'])];
    }
    $tourtypes->replaceLieux($id, $ordre);
    $avecLieux = $tourtypes->findAvecLieux($id);
    Response::success([
        'tourtype' => [
            'id' => $id,
            'nom' => $nom,
            'places' => array_map($lieuPublic, $avecLieux['lieux'] ?? []),
        ],
    ]);
});

$router->register('tourtypes.move_places', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $to = is_string($payload['to'] ?? null) ? trim((string) $payload['to']) : '';
    $rawPlaces = $payload['places'] ?? null;
    if ($to === '' || !is_array($rawPlaces) || $rawPlaces === []) {
        Response::error('INVALID_PAYLOAD', 'Indiquez la tournée cible et au moins un point.', 400);
    }
    $placeIds = [];
    foreach ($rawPlaces as $pid) {
        if (is_string($pid) && trim($pid) !== '') {
            $placeIds[] = trim($pid);
        }
    }
    if ($placeIds === []) {
        Response::error('INVALID_PAYLOAD', 'Indiquez au moins un identifiant de point valide.', 400);
    }
    $tourtypes = new TourneesTypesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    if ($tourtypes->find($to) === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée type inconnue.', 404);
    }
    $result = $tourtypes->movePlaces($to, $placeIds);
    $joursFr = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    $warnings = [];
    foreach ($result['removed_from'] as $removed) {
        if ($removed['future_dates'] === []) {
            continue;
        }
        $ts = strtotime((string) $removed['future_dates'][0]);
        $jour = $ts !== false ? $joursFr[(int) date('w', $ts)] : (string) $removed['future_dates'][0];
        $count = (int) $removed['count'];
        $warnings[] = sprintf(
            '%s : %d %s retiré%s, déjà au planning de %s',
            (string) $removed['nom'],
            $count,
            $count > 1 ? 'points' : 'point',
            $count > 1 ? 's' : '',
            $jour
        );
    }
    Response::success([
        'tourtype' => [
            'id' => (string) $result['tourtype']['id'],
            'nom' => (string) $result['tourtype']['nom'],
            'places' => array_map($lieuPublic, $result['tourtype']['lieux'] ?? []),
        ],
        'added_count' => $result['added_count'],
        'removed_from' => $result['removed_from'],
        'warnings' => $warnings,
    ]);
});

$router->register('tourtypes.delete', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    $tourtypes = new TourneesTypesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    if ($tourtypes->find($id) === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée type inconnue.', 404);
    }
    if ($tourtypes->affectationsFutures($id) > 0) {
        Response::error('TOURTYPE_PLANNED', 'Cette tournée est prévue au planning. Retirez-la d’abord du planning.', 409);
    }
    $tourtypes->delete($id);
    Response::success(['deleted' => true]);
});

// ---------------------------------------------------------------- planning ---

/** Lundi de la semaine contenant la date passée (ou d'aujourd'hui). */
$lundiDe = static function (string $date): string {
    $ts = strtotime($date);
    if ($ts === false) {
        $ts = time();
    }
    $jour = (int) date('N', $ts);

    return date('Y-m-d', $ts - ($jour - 1) * 86400);
};

/** Passe à « non_faite » toute affectation passée jamais démarrée (M3). */
$marquerNonFaites = static function (array $session): void {
    $affectations = new AffectationsRepository(Database::get(Config::all()), (string) $session['entreprise_id']);
    $affectations->marquerNonFaites(date('Y-m-d'));
};

$router->register('planning.week', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe, $marquerNonFaites): void {
    $session = $sessionOuRefusee();
    $marquerNonFaites($session);
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && trim((string) $payload['date']) !== '' ? (string) $payload['date'] : date('Y-m-d');
    $lundi = $lundiDe($date);
    $affectations = new AffectationsRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $rows = $affectations->semaine($lundi);
    $jours = [];
    for ($i = 0; $i < 7; $i++) {
        $jourDate = date('Y-m-d', strtotime($lundi) + $i * 86400);
        $jours[] = [
            'date' => $jourDate,
            'label' => ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'][$i],
            'affectations' => [],
        ];
    }
    foreach ($rows as $row) {
        $index = (int) floor((strtotime((string) $row['date']) - strtotime($lundi)) / 86400);
        if ($index < 0 || $index > 6) {
            continue;
        }
        $jours[$index]['affectations'][] = [
            'id' => (string) $row['id'],
            'tourtype_id' => (string) $row['tournee_type_id'],
            'tourtype_nom' => (string) $row['tournee_type_nom'],
            'chauffeur_id' => (string) $row['chauffeur_id'],
            'chauffeur_nom' => (string) $row['chauffeur_nom'],
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
        ];
    }
    Response::success(['lundi' => $lundi, 'days' => $jours]);
});

$router->register('planning.assign', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) ? (string) $payload['date'] : '';
    $tourTypeId = is_string($payload['tourtype_id'] ?? null) ? (string) $payload['tourtype_id'] : '';
    $chauffeurId = is_string($payload['chauffeur_id'] ?? null) ? (string) $payload['chauffeur_id'] : '';
    $depart = is_string($payload['depart_prevu'] ?? null) ? (string) $payload['depart_prevu'] : null;
    if ($date === '' || $tourTypeId === '' || $chauffeurId === '') {
        Response::error('INVALID_ASSIGN', 'Renseignez la date, la tournée type et le chauffeur.', 400);
    }
    // M4c : le passé est en lecture seule (Terminée / Non faite, jamais modifié).
    if ($date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible de modifier une journée passée.', 400);
    }
    $pdo = $pdoDeSession($session);
    $tourtypes = new TourneesTypesRepository($pdo, (string) $session['entreprise_id']);
    $utilisateurs = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    $affectations = new AffectationsRepository($pdo, (string) $session['entreprise_id']);
    if ($tourtypes->find($tourTypeId) === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée type inconnue.', 404);
    }
    $chauffeur = $utilisateurs->find($chauffeurId);
    if ($chauffeur === null || (int) $chauffeur['actif'] !== 1) {
        Response::error('CHAUFFEUR_NOT_FOUND', 'Compte inconnu ou désactivé.', 404);
    }
    $conflit = null;
    $existant = $affectations->findByJourChauffeur($date, $chauffeurId);
    if ($existant !== null && (string) $existant['tournee_type_id'] !== $tourTypeId) {
        $typePrecedent = $tourtypes->find((string) $existant['tournee_type_id']);
        $nom = $typePrecedent !== null ? (string) $typePrecedent['nom'] : 'une autre tournée';
        $conflit = ['message' => $chauffeur['nom'] . ' a déjà ' . $nom . ' ce jour-là.'];
    }
    $id = $affectations->upsert($date, $tourTypeId, $chauffeurId, $depart);
    Response::success(['id' => $id, 'conflit' => $conflit]);
});

$router->register('planning.unassign', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    if ($id === '') {
        Response::error('INVALID_ASSIGN', 'Affectation inconnue.', 400);
    }
    // M4c : le passé est en lecture seule — une affectation passée ne peut pas
    // être retirée (son statut raconte ce qui s'est passé ou pas).
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affStmt = $pdo->prepare('SELECT date, tournee_type_id FROM affectations WHERE entreprise_id = ? AND id = ?');
    $affStmt->execute([$entrepriseId, $id]);
    $affRow = $affStmt->fetch(\PDO::FETCH_ASSOC);
    $date = is_array($affRow) ? (string) ($affRow['date'] ?? '') : '';
    $tourneeTypeId = is_array($affRow) ? (string) ($affRow['tournee_type_id'] ?? '') : '';
    if ($date !== '' && $date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible de modifier une journée passée.', 400);
    }

    $pdo->beginTransaction();
    try {
        (new AffectationsRepository($pdo, $entrepriseId))->unassign($id);
        if ($tourneeTypeId !== '') {
            $resteStmt = $pdo->prepare(
                'SELECT COUNT(*) FROM affectations WHERE entreprise_id = ? AND tournee_type_id = ?'
            );
            $resteStmt->execute([$entrepriseId, $tourneeTypeId]);
            if ((int) $resteStmt->fetchColumn() === 0) {
                $supprType = $pdo->prepare(
                    'DELETE FROM tournees_types WHERE entreprise_id = ? AND id = ? AND ponctuelle = 1'
                );
                $supprType->execute([$entrepriseId, $tourneeTypeId]);
            }
        }
        $pdo->commit();
    } catch (\Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    Response::success(['removed' => true]);
});

$router->register('planning.copy_previous_week', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && trim((string) $payload['date']) !== '' ? (string) $payload['date'] : date('Y-m-d');
    $lundiCible = $lundiDe($date);
    $lundiSource = date('Y-m-d', strtotime($lundiCible) - 7 * 86400);
    $affectations = new AffectationsRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    [$copied, $deja] = $affectations->copySemaine($lundiSource, $lundiCible);
    Response::success(['copied' => $copied, 'deja_affectees' => $deja]);
});

// ---------------------------------------------------------------- tournées ---

$router->register('tours.today', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic, $marquerNonFaites): void {
    $session = $sessionOuRefusee();
    $marquerNonFaites($session);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $tournees = new TourneesRepository($pdo, $entrepriseId);
    $arrets = new ArretsRepository($pdo, $entrepriseId);
    $aujourdhui = date('Y-m-d');
    $result = [];
    foreach ($affectations->deuxJours((string) $session['utilisateur']['id'], $aujourdhui) as $row) {
        $avecLieux = $tourtypes->findAvecLieux((string) $row['tournee_type_id']);
        // Tournée déjà démarrée ce jour-là pour cette affectation ?
        $tournee = $pdo->prepare(
            'SELECT id FROM tournees WHERE entreprise_id = ? AND affectation_id = ? ORDER BY cree_le DESC LIMIT 1'
        );
        $tournee->execute([$entrepriseId, $row['id']]);
        $tourneeId = $tournee->fetchColumn();
        $result[] = [
            'affectation_id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tourtype_id' => (string) $row['tournee_type_id'],
            'tourtype_nom' => (string) $row['tournee_type_nom'],
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
            'tournee_id' => $tourneeId !== false ? (string) $tourneeId : null,
            'places' => array_map($lieuPublic, $avecLieux['lieux'] ?? []),
        ];
    }
    Response::success(['today' => $aujourdhui, 'tours' => $result]);
});

// V1.3.2 : calendrier du chauffeur — SES affectations de la semaine (lecture seule).
$router->register('planning.mine', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $payload['date']) === 1
        ? (string) $payload['date']
        : date('Y-m-d');
    $lundi = $lundiDe($date);
    $dimanche = date('Y-m-d', strtotime($lundi) + 6 * 86400);
    $pdo = $pdoDeSession($session);
    $statement = $pdo->prepare(
        'SELECT a.id, a.date, a.depart_prevu, a.statut, tt.nom AS tournee_nom,
                (SELECT COUNT(*) FROM tournees_types_lieux ttl
                 WHERE ttl.tournee_type_id = a.tournee_type_id AND ttl.archive = 0) AS points
         FROM affectations a
         JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.chauffeur_id = ? AND a.date BETWEEN ? AND ?
         ORDER BY a.date, a.depart_prevu'
    );
    $statement->execute([(string) $session['entreprise_id'], (string) $session['utilisateur']['id'], $lundi, $dimanche]);
    $affectations = [];
    foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
        $affectations[] = [
            'id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tournee_nom' => (string) $row['tournee_nom'],
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
            'points' => (int) $row['points'],
        ];
    }
    Response::success(['lundi' => $lundi, 'affectations' => $affectations]);
});

$router->register('tours.sync', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $events = is_array($payload['events'] ?? null) ? array_values($payload['events']) : [];
    if ($events === [] || count($events) > 200) {
        Response::error('INVALID_SYNC', 'Lot d’événements invalide.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $service = new SyncService(
        $pdo,
        $entrepriseId,
        new EvenementsRepository($pdo, $entrepriseId),
        new TourneesRepository($pdo, $entrepriseId),
        new ArretsRepository($pdo, $entrepriseId),
        new PausesRepository($pdo, $entrepriseId),
        new AffectationsRepository($pdo, $entrepriseId),
        new LieuxRepository($pdo, $entrepriseId),
        new DureesApprises($pdo, new LieuxRepository($pdo, $entrepriseId), $entrepriseId)
    );
    $results = [];
    foreach ($events as $event) {
        $id = is_array($event) ? (string) ($event['id'] ?? '') : '';
        try {
            $results[] = ['id' => $id, 'status' => $service->process(is_array($event) ? $event : [], (string) $session['utilisateur']['id'])];
        } catch (Throwable) {
            $results[] = ['id' => $id, 'status' => 'refuse'];
        }
    }
    Response::success(['results' => $results]);
});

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
    foreach ($arretsRepo->pourExport($ids) as $arret) {
        $arretsParTournee[(string) $arret['tournee_id']][] = $arret;
    }
    $plansParTournee = $evenementsRepo->plansParTournees($ids);

    $statutsArrets = ['fait' => 'livre', 'deja_fait' => 'livre',
        'echec_reussi' => 'echec', 'echec_echoue' => 'echec', 'echec' => 'echec',
        'saute' => 'saute', 'prevu' => 'a_venir'];
    $construireTournee = static function (array $t) use ($compteurs, $pauses, $arretsParTournee, $plansParTournee, $statutsArrets, $initiales, $enSecondes, $maintenant): array {
        $id = (string) $t['id'];
        $statut = $t['fin_reelle'] !== null ? 'terminee' : ($t['depart_reel'] !== null ? 'en_cours' : 'pas_partie');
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
        $ecartMin = null;
        $finPrevueAt = $enSecondes($t['fin_prevue'] !== null ? (string) $t['fin_prevue'] : null);
        if ($finPrevueAt !== null && $finPlanifiee !== null) {
            $ecartMin = (int) round(($finPrevueAt - strtotime($finPlanifiee)) / 60);
        }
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
            $arrets[] = [
                'id' => (string) $arret['arret_id'],
                'position' => (int) $arret['position'],
                'nom' => (string) $arret['nom'],
                'adresse' => (string) $arret['adresse'],
                'lat' => $arret['lat'] !== null ? (float) $arret['lat'] : null,
                'lng' => $arret['lng'] !== null ? (float) $arret['lng'] : null,
                'statut' => $statutsArrets[(string) $arret['statut']] ?? 'a_venir',
                'arrivee_prevue' => $arret['arrivee_prevue'],
                'arrivee_reelle' => $arret['arrivee_reelle'],
                'fin_sur_place' => $arret['fin_sur_place'],
                'motif_echec' => $arret['motif_echec'],
            ];
        }
        return [
            'id' => $id,
            'statut' => $statut,
            'chauffeur' => [
                'id' => $t['chauffeur_id'] !== null ? (string) $t['chauffeur_id'] : null,
                'nom' => $t['chauffeur_nom'] !== null ? (string) $t['chauffeur_nom'] : null,
                'initiales' => $initiales($t['chauffeur_nom']),
                'telephone' => $t['chauffeur_telephone'] !== null ? (string) $t['chauffeur_telephone'] : null,
            ],
            'tournee_type' => [
                'id' => $t['tournee_type_id'] !== null ? (string) $t['tournee_type_id'] : null,
                'nom' => $t['tournee_type_nom'] !== null ? (string) $t['tournee_type_nom'] : null,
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
    foreach ($affectations as $affectation) {
        $couple = (string) $affectation['tournee_type_id'] . '|' . (string) $affectation['chauffeur_id'];
        if (isset($affectationsDejaLiees[(string) $affectation['id']]) || isset($couplesDejaLies[$couple])) {
            continue;
        }
        $liste[] = [
            'id' => 'affectation-' . (string) $affectation['id'],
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
            ],
            'depart_prevu' => $affectation['depart_prevu'],
            'depart_reel' => null,
            'fin_reelle' => null,
            'en_pause' => false,
            'pause_depuis' => null,
            'compteurs' => ['total' => 0, 'livres' => 0, 'echecs' => 0, 'sautes' => 0],
            'fin_prevue' => null,
            'fin_planifiee' => null,
            'ecart_min' => null,
            'position' => null,
            'plan' => null,
            'arrets' => [],
        ];
    }
    Response::success(['tours' => $liste]);
});

// ------------------------------------------------------------ historique ---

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
    $tournees = new TourneesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $rows = $chauffeurId !== null
        ? $tournees->parChauffeur($chauffeurId, $depuis, $jusquA)
        : $tournees->toutes($depuis, $jusquA);
    // Arrêts et lieux des tournées : colonnes de l'export (V1.1.2).
    $arretsParTournee = [];
    $ids = array_map(static fn (array $row): string => (string) $row['id'], $rows);
    foreach ((new ArretsRepository($pdoDeSession($session), (string) $session['entreprise_id']))->pourExport($ids) as $arret) {
        $arretsParTournee[(string) $arret['tournee_id']][] = $arret;
    }
    $statuts = ['prevu' => 'pending', 'fait' => 'done', 'echec' => 'failed', 'saute' => 'skipped'];
    $list = [];
    foreach ($rows as $row) {
        $id = (string) $row['id'];
        $stops = [];
        foreach ($arretsParTournee[$id] ?? [] as $arret) {
            $stops[] = [
                'id' => (string) $arret['arret_id'],
                'order' => (int) $arret['position'],
                'nom' => $arret['nom'],
                'label' => $arret['adresse'],
                'type' => $arret['type'],
                'enseigne' => $arret['enseigne'],
                'window' => $arret['creneau_debut'] || $arret['creneau_fin']
                    ? ['start' => $arret['creneau_debut'], 'end' => $arret['creneau_fin']]
                    : null,
                'etaAt' => $arret['arrivee_prevue'],
                'arrivedAt' => $arret['arrivee_reelle'],
                'doneAt' => $arret['fin_sur_place'],
                'status' => $statuts[(string) $arret['statut']] ?? 'pending',
                'failReason' => $arret['motif_echec'],
                'telephone' => $arret['telephone'],
                'email' => $arret['email'],
                'informations' => $arret['informations'],
                'placeId' => (string) $arret['lieu_id'],
            ];
        }
        $list[] = [
            'id' => $id,
            'date' => (string) $row['date'],
            'chauffeur_nom' => $row['chauffeur_nom'],
            'tournee_type_nom' => $row['tournee_type_nom'],
            'depart_reel' => $row['depart_reel'],
            'fin_reelle' => $row['fin_reelle'],
            'distance_m' => $row['distance_m'] !== null ? (int) $row['distance_m'] : null,
            'conduite_s' => $row['conduite_s'] !== null ? (int) $row['conduite_s'] : null,
            'sur_place_s' => $row['sur_place_s'] !== null ? (int) $row['sur_place_s'] : null,
            'pauses_s' => (int) $row['pauses_s'],
            'startedAt' => $row['depart_reel'],
            'tourTypeName' => $row['tournee_type_nom'],
            'stops' => $stops,
        ];
    }
    Response::success(['tours' => $list]);
});

// ------------------------------------------------------------------ comptes ---

$router->register('users.list', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $users = new UtilisateursRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    Response::success(['users' => array_map(static fn (array $u): array => [
        'id' => (string) $u['id'],
        'nom' => (string) $u['nom'],
        'email' => (string) $u['email'],
        'telephone' => $u['telephone'] !== null ? (string) $u['telephone'] : null,
        'role' => (string) $u['role'],
        'actif' => (bool) $u['actif'],
        'doit_changer_mdp' => (bool) $u['doit_changer_mdp'],
        'derniere_connexion' => $u['derniere_connexion'],
        'cree_le' => $u['cree_le'] ?? null,
    ], $users->list())]);
});

$router->register('users.create', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $motDePasseTemporaire): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $nom = is_string($payload['nom'] ?? null) ? trim((string) $payload['nom']) : '';
    $email = is_string($payload['email'] ?? null) ? trim((string) $payload['email']) : '';
    $role = in_array($payload['role'] ?? null, ['admin', 'dispatcher', 'chauffeur'], true) ? (string) $payload['role'] : 'chauffeur';
    $telephone = is_string($payload['telephone'] ?? null) ? mb_substr(trim((string) $payload['telephone']), 0, 40) : null;
    if ($nom === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        Response::error('INVALID_USER', 'Renseignez un nom et un e-mail valides.', 400);
    }
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    if ($users->findByEmail($email) !== null) {
        Response::error('EMAIL_TAKEN', 'Cet e-mail est déjà utilisé dans l’entreprise.', 409);
    }
    $temporaire = $motDePasseTemporaire();
    $id = $users->create([
        'nom' => $nom,
        'email' => $email,
        'telephone' => $telephone !== '' ? $telephone : null,
        'password_hash' => password_hash($temporaire, PASSWORD_DEFAULT),
        'role' => $role,
        'actif' => 1,
        'doit_changer_mdp' => 1,
    ]);
    Response::success(['id' => $id, 'temporary_password' => $temporaire]); // affiché une seule fois
});

$router->register('users.update', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    $fields = [];
    if (is_string($payload['nom'] ?? null) && trim((string) $payload['nom']) !== '') {
        $fields['nom'] = trim((string) $payload['nom']);
    }
    if (is_string($payload['email'] ?? null) && filter_var((string) $payload['email'], FILTER_VALIDATE_EMAIL)) {
        $fields['email'] = trim((string) $payload['email']);
    }
    if (array_key_exists('telephone', $payload)) {
        // Champ facultatif : quarante caractères max, vide = retiré.
        $telephone = is_string($payload['telephone'] ?? null) ? mb_substr(trim((string) $payload['telephone']), 0, 40) : null;
        $fields['telephone'] = $telephone !== '' ? $telephone : null;
    }
    if (in_array($payload['role'] ?? null, ['admin', 'dispatcher', 'chauffeur'], true)) {
        $fields['role'] = (string) $payload['role'];
    }
    if ($id === '' || $fields === []) {
        Response::error('INVALID_USER', 'Rien à mettre à jour.', 400);
    }
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    $cible = $users->find($id);
    if ($cible === null) {
        Response::error('USER_NOT_FOUND', 'Compte inconnu.', 404);
    }
    if (isset($fields['email']) && ($autre = $users->findByEmail($fields['email'])) !== null
        && (string) $autre['id'] !== $id
    ) {
        Response::error('EMAIL_TAKEN', 'Cet e-mail est déjà utilisé dans l’entreprise.', 409);
    }
    // Impossible de retirer le rôle du dernier administrateur actif.
    if (isset($fields['role']) && $fields['role'] !== 'admin'
        && (string) $cible['role'] === 'admin' && (int) $cible['actif'] === 1
        && $users->countAdminsActifs() <= 1
    ) {
        Response::error('LAST_ADMIN', 'Impossible de retirer le rôle du dernier administrateur actif.', 409);
    }
    $users->update($id, $fields);
    Response::success(['updated' => true]);
});

$router->register('users.reset_password', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $motDePasseTemporaire): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    if ($users->find($id) === null) {
        Response::error('USER_NOT_FOUND', 'Compte inconnu.', 404);
    }
    $temporaire = $motDePasseTemporaire();
    $users->update($id, [
        'password_hash' => password_hash($temporaire, PASSWORD_DEFAULT),
        'doit_changer_mdp' => 1,
    ]);
    // Toutes les sessions du compte sont supprimées.
    (new SessionsRepository($pdo, (string) $session['entreprise_id']))->deleteAllForUser($id);
    Response::success(['temporary_password' => $temporaire]); // affiché une seule fois
});

$router->register('users.deactivate', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    if ($id === (string) $session['utilisateur']['id']) {
        Response::error('SELF_DEACTIVATE', 'Impossible de désactiver votre propre compte.', 409);
    }
    $pdo = $pdoDeSession($session);
    $users = new UtilisateursRepository($pdo, (string) $session['entreprise_id']);
    $cible = $users->find($id);
    if ($cible === null) {
        Response::error('USER_NOT_FOUND', 'Compte inconnu.', 404);
    }
    if ((string) $cible['role'] === 'admin' && (int) $cible['actif'] === 1 && $users->countAdminsActifs() <= 1) {
        Response::error('LAST_ADMIN', 'Impossible de désactiver le dernier administrateur actif.', 409);
    }
    $users->update($id, ['actif' => 0]);
    (new SessionsRepository($pdo, (string) $session['entreprise_id']))->deleteAllForUser($id);
    Response::success(['deactivated' => true]);
});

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

// ------------------------------------------------ répartition automatique ---

$creerRepartitionService = static function () use ($buildRouting): RepartitionService {
    $routing = $buildRouting();
    $tsp = new TspSolver(
        (int) Config::get('optimizer.exact_max', 14),
        (int) Config::get('optimizer.two_opt_passes', 12),
        (int) Config::get('optimizer.multi_starts', 10)
    );

    return new RepartitionService(
        $routing['osrm'],
        $routing['tomtom'],
        $tsp,
        (array) Config::get('prediction', []),
        (string) Config::get('app.timezone', 'Europe/Paris')
    );
};

$router->register('repartition.disponibles', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $payload['date']) === 1
        ? (string) $payload['date']
        : date('Y-m-d', strtotime('+1 day'));

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $utilisateurs = (new UtilisateursRepository($pdo, $entrepriseId))->listActifs();
    $affectations = (new AffectationsRepository($pdo, $entrepriseId))->duJour($date);

    $parChauffeur = [];
    foreach ($affectations as $aff) {
        $cid = (string) $aff['chauffeur_id'];
        if (!isset($parChauffeur[$cid])) {
            $parChauffeur[$cid] = (string) $aff['tournee_type_nom'];
        }
    }

    $chauffeurs = [];
    foreach ($utilisateurs as $u) {
        if ((string) ($u['role'] ?? '') !== 'chauffeur') {
            continue;
        }
        $id = (string) $u['id'];
        $dejaAffecte = isset($parChauffeur[$id]);
        $chauffeurs[] = [
            'id' => $id,
            'nom' => (string) $u['nom'],
            'initiales' => RepartitionService::initiales((string) $u['nom']),
            'deja_affecte' => $dejaAffecte,
            'tournee_nom' => $dejaAffecte ? $parChauffeur[$id] : null,
        ];
    }

    Response::success(['date' => $date, 'chauffeurs' => $chauffeurs]);
});

$router->register('repartition.calculer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $creerRepartitionService): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();

    $pointIdsRaw = is_array($payload['point_ids'] ?? null) ? $payload['point_ids'] : [];
    $chauffeurIdsRaw = is_array($payload['chauffeur_ids'] ?? null) ? $payload['chauffeur_ids'] : [];
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $heureDepart = is_string($payload['heure_depart'] ?? null) && trim((string) $payload['heure_depart']) !== ''
        ? trim((string) $payload['heure_depart'])
        : RepartitionService::DEFAULT_HEURE_DEPART;
    $dureeMax = isset($payload['duree_max']) && is_numeric($payload['duree_max'])
        ? (int) $payload['duree_max']
        : RepartitionService::DEFAULT_DUREE_MAX;
    $chargement = isset($payload['chargement_min']) && is_numeric($payload['chargement_min'])
        ? (int) $payload['chargement_min']
        : RepartitionService::DEFAULT_CHARGEMENT;

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    if ($entreprise === null || $entreprise['depot_lat'] === null || $entreprise['depot_lng'] === null) {
        Response::error('DEPOT_MISSING', 'Configurez d’abord l’adresse du dépôt dans les réglages.', 400);
    }
    $depot = ['lat' => (float) $entreprise['depot_lat'], 'lng' => (float) $entreprise['depot_lng']];

    $lieuxRepo = new LieuxRepository($pdo, $entrepriseId);
    $pointsById = [];
    foreach ($lieuxRepo->list() as $lieu) {
        $pointsById[(string) $lieu['id']] = $lieu;
    }

    $points = [];
    $vusPoints = [];
    foreach ($pointIdsRaw as $rawId) {
        $pid = is_string($rawId) ? trim($rawId) : '';
        if ($pid === '' || isset($vusPoints[$pid])) {
            continue;
        }
        if (!isset($pointsById[$pid])) {
            Response::error('POINT_NOT_FOUND', 'Un des points sélectionnés est introuvable.', 404);
        }
        $vusPoints[$pid] = true;
        $points[] = $pointsById[$pid];
    }

    $usersRepo = new UtilisateursRepository($pdo, $entrepriseId);
    $chauffeursById = [];
    foreach ($usersRepo->listActifs() as $u) {
        if ((string) ($u['role'] ?? '') === 'chauffeur') {
            $chauffeursById[(string) $u['id']] = $u;
        }
    }

    $chauffeurs = [];
    $vusChauffeurs = [];
    foreach ($chauffeurIdsRaw as $rawId) {
        $cid = is_string($rawId) ? trim($rawId) : '';
        if ($cid === '' || isset($vusChauffeurs[$cid])) {
            continue;
        }
        if (!isset($chauffeursById[$cid])) {
            Response::error('CHAUFFEUR_NOT_FOUND', 'Un chauffeur sélectionné est introuvable ou inactif.', 404);
        }
        $vusChauffeurs[$cid] = true;
        $chauffeurs[] = $chauffeursById[$cid];
    }

    try {
        $resultat = $creerRepartitionService()->calculer(
            $depot,
            $points,
            $chauffeurs,
            $entreprise,
            $date,
            $heureDepart,
            $dureeMax,
            $chargement
        );
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_REPARTITION', $error->getMessage(), 400);
    } catch (RuntimeException) {
        Response::error(
            'ROUTING_UNAVAILABLE',
            'Le service de calcul d’itinéraire est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    Response::success($resultat);
});

$router->register('repartition.evaluer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $creerRepartitionService): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();

    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $heureDepart = is_string($payload['heure_depart'] ?? null) && trim((string) $payload['heure_depart']) !== ''
        ? trim((string) $payload['heure_depart'])
        : RepartitionService::DEFAULT_HEURE_DEPART;
    $dureeMax = isset($payload['duree_max']) && is_numeric($payload['duree_max'])
        ? (int) $payload['duree_max']
        : RepartitionService::DEFAULT_DUREE_MAX;
    $chargement = isset($payload['chargement_min']) && is_numeric($payload['chargement_min'])
        ? (int) $payload['chargement_min']
        : RepartitionService::DEFAULT_CHARGEMENT;
    $tourneesRaw = is_array($payload['tournees'] ?? null) ? array_values($payload['tournees']) : [];
    $modifiees = is_array($payload['modifiees'] ?? null) ? array_values($payload['modifiees']) : [];

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    if ($entreprise === null || $entreprise['depot_lat'] === null || $entreprise['depot_lng'] === null) {
        Response::error('DEPOT_MISSING', 'Configurez d’abord l’adresse du dépôt dans les réglages.', 400);
    }
    $depot = ['lat' => (float) $entreprise['depot_lat'], 'lng' => (float) $entreprise['depot_lng']];

    $pointsById = [];
    foreach ((new LieuxRepository($pdo, $entrepriseId))->list() as $lieu) {
        $pointsById[(string) $lieu['id']] = $lieu;
    }
    $chauffeursById = [];
    foreach ((new UtilisateursRepository($pdo, $entrepriseId))->listActifs() as $u) {
        if ((string) ($u['role'] ?? '') === 'chauffeur') {
            $chauffeursById[(string) $u['id']] = $u;
        }
    }

    $tourneesInput = [];
    foreach ($tourneesRaw as $item) {
        if (!is_array($item)) {
            Response::error('INVALID_REPARTITION', 'Format de tournée invalide.', 400);
        }
        $tourneesInput[] = [
            'chauffeur_id' => is_string($item['chauffeur_id'] ?? null) ? (string) $item['chauffeur_id'] : '',
            'point_ids' => is_array($item['point_ids'] ?? null) ? array_values($item['point_ids']) : [],
        ];
    }

    try {
        $resultat = $creerRepartitionService()->evaluer(
            $depot,
            $tourneesInput,
            $pointsById,
            $chauffeursById,
            $entreprise,
            $date,
            $heureDepart,
            $dureeMax,
            $modifiees,
            $chargement
        );
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_REPARTITION', $error->getMessage(), 400);
    } catch (RuntimeException) {
        Response::error(
            'ROUTING_UNAVAILABLE',
            'Le service de calcul d’itinéraire est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    Response::success($resultat);
});

$router->register('repartition.affecter', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();

    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
        Response::error('INVALID_DATE', 'Date invalide (AAAA-MM-JJ attendu).', 400);
    }
    $dt = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    if ($dt === false || $dt->format('Y-m-d') !== $date) {
        Response::error('INVALID_DATE', 'Date invalide.', 400);
    }
    if ($date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible d’affecter une journée passée.', 400);
    }

    $heureDepart = is_string($payload['heure_depart'] ?? null) && trim((string) $payload['heure_depart']) !== ''
        ? trim((string) $payload['heure_depart'])
        : RepartitionService::DEFAULT_HEURE_DEPART;
    if (preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $heureDepart) !== 1) {
        Response::error('INVALID_REPARTITION', 'Heure de départ invalide.', 400);
    }

    $dureeMax = isset($payload['duree_max']) && is_numeric($payload['duree_max'])
        ? (int) $payload['duree_max']
        : RepartitionService::DEFAULT_DUREE_MAX;
    if ($dureeMax < RepartitionService::MIN_DUREE_MAX || $dureeMax > RepartitionService::MAX_DUREE_MAX) {
        Response::error('INVALID_REPARTITION', 'La durée maximale doit être comprise entre 2 h et 12 h.', 400);
    }

    $tourneesRaw = is_array($payload['tournees'] ?? null) ? array_values($payload['tournees']) : [];
    if (count($tourneesRaw) < 1 || count($tourneesRaw) > RepartitionService::MAX_CHAUFFEURS) {
        Response::error('INVALID_REPARTITION', 'Sélectionnez entre 1 et 10 tournées.', 400);
    }
    $enregistrerTypes = !empty($payload['enregistrer_types']);

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $pointsById = [];
    foreach ((new LieuxRepository($pdo, $entrepriseId))->list() as $lieu) {
        $pointsById[(string) $lieu['id']] = true;
    }
    $chauffeursById = [];
    foreach ((new UtilisateursRepository($pdo, $entrepriseId))->listActifs() as $u) {
        if ((string) ($u['role'] ?? '') === 'chauffeur') {
            $chauffeursById[(string) $u['id']] = $u;
        }
    }

    $jjmm = $dt->format('d/m');
    $tournees = [];
    $chauffeursVus = [];
    foreach ($tourneesRaw as $idx => $item) {
        if (!is_array($item)) {
            Response::error('INVALID_REPARTITION', 'Format de tournée invalide.', 400);
        }
        $chauffeurId = is_string($item['chauffeur_id'] ?? null) ? trim((string) $item['chauffeur_id']) : '';
        if ($chauffeurId === '' || !isset($chauffeursById[$chauffeurId])) {
            Response::error('CHAUFFEUR_NOT_FOUND', 'Un chauffeur sélectionné est introuvable ou inactif.', 404);
        }
        if (isset($chauffeursVus[$chauffeurId])) {
            Response::error('INVALID_REPARTITION', 'Un chauffeur ne peut pas être affecté deux fois.', 400);
        }
        $chauffeursVus[$chauffeurId] = true;

        $pointIdsRaw = is_array($item['point_ids'] ?? null) ? array_values($item['point_ids']) : [];
        $pointIds = [];
        $vusPts = [];
        foreach ($pointIdsRaw as $rawPid) {
            $pid = is_string($rawPid) ? trim($rawPid) : '';
            if ($pid === '' || isset($vusPts[$pid])) {
                continue;
            }
            if (!isset($pointsById[$pid])) {
                Response::error('POINT_NOT_FOUND', 'Un des points sélectionnés est introuvable.', 404);
            }
            $vusPts[$pid] = true;
            $pointIds[] = $pid;
        }
        if ($pointIds === []) {
            Response::error('INVALID_REPARTITION', 'Chaque tournée à affecter doit contenir au moins un point.', 400);
        }

        $nomSaisi = is_string($item['nom'] ?? null) ? trim((string) $item['nom']) : '';
        $nom = $nomSaisi !== '' ? mb_substr($nomSaisi, 0, 120) : ('Répartition ' . $jjmm . ' · ' . ($idx + 1));

        $tournees[] = [
            'chauffeur_id' => $chauffeurId,
            'chauffeur_nom' => (string) $chauffeursById[$chauffeurId]['nom'],
            'point_ids' => $pointIds,
            'nom' => $nom,
        ];
    }

    $tourtypesRepo = new TourneesTypesRepository($pdo, $entrepriseId);
    $affectationsRepo = new AffectationsRepository($pdo, $entrepriseId);

    $pdo->beginTransaction();
    try {
        // Revérifier que chaque chauffeur est toujours libre à cette date.
        $conflits = [];
        foreach ($tournees as $t) {
            $existant = $affectationsRepo->findByJourChauffeur($date, $t['chauffeur_id']);
            if ($existant !== null) {
                $typePrecedent = $tourtypesRepo->find((string) $existant['tournee_type_id']);
                $tourneeNom = $typePrecedent !== null ? (string) $typePrecedent['nom'] : 'une autre tournée';
                $conflits[] = [
                    'chauffeur_id' => $t['chauffeur_id'],
                    'chauffeur_nom' => $t['chauffeur_nom'],
                    'tournee_nom' => $tourneeNom,
                    'message' => $t['chauffeur_nom'] . ' est déjà affecté à ' . $tourneeNom . '.',
                ];
            }
        }

        if ($conflits !== []) {
            $pdo->rollBack();
            Response::error(
                'CHAUFFEUR_INDISPONIBLE',
                'Un ou plusieurs chauffeurs sont déjà affectés ce jour-là.',
                409,
                ['conflits' => $conflits]
            );
        }

        $creees = [];
        foreach ($tournees as $t) {
            $tourTypeId = Repository::uuid();
            $tourtypesRepo->create($tourTypeId, $t['nom'], !$enregistrerTypes);
            $tourtypesRepo->replaceLieux(
                $tourTypeId,
                array_map(static fn (string $pid): array => ['id' => $pid, 'archive' => false], $t['point_ids'])
            );
            $affectationId = $affectationsRepo->upsert($date, $tourTypeId, $t['chauffeur_id'], $heureDepart);
            $creees[] = [
                'affectation_id' => $affectationId,
                'tournee_type_id' => $tourTypeId,
                'chauffeur_id' => $t['chauffeur_id'],
                'nom' => $t['nom'],
            ];
        }

        $pdo->commit();
    } catch (\Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    Response::success([
        'date' => $date,
        'affectees' => count($creees),
        'tournees' => $creees,
    ]);
});
