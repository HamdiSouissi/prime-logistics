<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\ForfaitService;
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
 * API métier — reprise des données du téléphone (migration.import_device).
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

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

    // V1.7 : tout est contrôlé avant la moindre écriture.
    $ligneForfait = (new ForfaitService($pdo))->ligne($entreprise);
    foreach ($typesRecus as $raw) {
        $idType = is_array($raw) && is_string($raw['id'] ?? null) ? $uuidDe($raw['id'], 'tournee-type:' . $raw['id']) : null;
        if ($idType !== null && $types->find($idType) === null) {
            Limites::verifierArrets($ligneForfait, count(array_unique(array_filter(
                is_array($raw['placeIds'] ?? null) ? $raw['placeIds'] : [],
                'is_string'
            ))));
        }
    }
    $pdo->beginTransaction();
    $ligneForfait = Limites::verrou($pdo, $entreprise);
    $pointsAvant = Limites::nombrePoints($pdo, $entreprise);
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
    try {
        Limites::verifierPoints($pdo, $entreprise, $ligneForfait, $lieuxAjoutes, true, $pointsAvant);
    } catch (\Throwable $erreur) {
        $pdo->rollBack();
        throw $erreur;
    }
    $pdo->commit();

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
