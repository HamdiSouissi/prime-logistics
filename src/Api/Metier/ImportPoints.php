<?php
declare(strict_types=1);

use PrimeLogistics\Services\Livraison\CodePalette;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Livraison\ConfigurationLivraison;
use PrimeLogistics\Services\Forfaits\Limites;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\UnitesRepository;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\AddressSearchService;
use PrimeLogistics\Services\NotificationService;
use PrimeLogistics\Support\Abbreviations;
use PrimeLogistics\Support\Logger;

/**
 * API métier — import des points d'un fichier (V1.6.1), en une seule transaction.
 * Inclus par public/api/index.php ; les rôles et le CSRF sont appliqués par la garde.
 */

$router->register('places.import', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $contactDe): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $brutes = $payload['lignes'] ?? null;
    if (!is_array($brutes) || $brutes === [] || count($brutes) > 500) {
        Response::error('INVALID_IMPORT', 'Importez de 1 à 500 lignes à la fois.', 400);
    }

    // Toutes les lignes sont contrôlées avant la moindre écriture.
    $heure = static function (mixed $valeur): ?string {
        if ($valeur === null || $valeur === '') {
            return null;
        }
        if (!is_string($valeur) || preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $valeur) !== 1) {
            throw new InvalidArgumentException('Le créneau doit être au format HH:MM.');
        }

        return $valeur;
    };
    $enseignes = ['carrefour-city', 'franprix', 'monoprix', 'intermarche', 'g20', 'auchan', 'autre'];
    $lignes = [];
    foreach (array_values($brutes) as $index => $raw) {
        try {
            if (!is_array($raw)) {
                throw new InvalidArgumentException('Ligne illisible.');
            }
            $type = ($raw['type'] ?? null) === 'boutique' ? 'boutique' : 'magasin';
            $numero = is_scalar($raw['numero'] ?? null) ? mb_substr(trim((string) $raw['numero']), 0, 30) : '';
            $tournee = is_string($raw['tournee'] ?? null) ? trim($raw['tournee']) : '';
            $lignes[] = [
                'tournee' => $tournee !== '' ? mb_substr($tournee, 0, 120) : null,
                'lieu' => [
                    'nom' => Validator::text($raw['nom'] ?? null, 'Le nom', 60),
                    'numero' => $numero !== '' ? $numero : null,
                    'adresse' => Validator::text($raw['adresse'] ?? null, 'L’adresse', 255, 3),
                    'lat' => Validator::latitude($raw['lat'] ?? null, 'Latitude'),
                    'lng' => Validator::longitude($raw['lng'] ?? null, 'Longitude'),
                    'type' => $type,
                    'enseigne' => $type === 'boutique' ? null : (in_array($raw['enseigne'] ?? null, $enseignes, true) ? $raw['enseigne'] : 'autre'),
                    'creneau_debut' => $heure($raw['creneau_debut'] ?? null),
                    'creneau_fin' => $heure($raw['creneau_fin'] ?? null),
                    ...$contactDe($raw),
                ],
                'colis' => is_array($raw['colis'] ?? null) ? $raw['colis'] : [],
            ];
        } catch (InvalidArgumentException $error) {
            Response::error('INVALID_IMPORT', 'Ligne ' . ($index + 1) . ' : ' . $error->getMessage(), 400);
        }
    }

    // V1.7.0.1 : colis joints aux lignes, datés au niveau de la requête.
    $nbColis = array_sum(array_map(static fn (array $l): int => count($l['colis']), $lignes));
    $dateColis = is_string($payload['date_colis'] ?? null) ? $payload['date_colis'] : '';
    if ($nbColis > 1500) {
        Response::error('INVALID_IMPORT', 'Importez au plus 1 500 colis à la fois.', 400);
    }
    if ($nbColis > 0) {
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $dateColis);
        if ($d === false || $d->format('Y-m-d') !== $dateColis) {
            Response::error('INVALID_IMPORT', 'Choisissez la date de livraison des colis.', 400);
        }
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    if ($nbColis > 0) {
        $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
        $forfait = (string) ($session['forfaitLigne']['forfait'] ?? 'interne');
        if (ConfigurationLivraison::etatModule(ConfigurationLivraison::definitionPour($pdo, $entrepriseId, $entreprise['activite'] ?? null), 'unites', $forfait) !== 'ouvert') {
            Response::error('INVALID_IMPORT', 'Les colis ne sont pas utilisés avec cette activité.', 400);
        }
    }
    $unites = new UnitesRepository($pdo, $entrepriseId);
    // Nature et zones des unités : celles de l'activité de l'entreprise.
    $nature = 'colis';
    $zonesActives = [];
    if ($nbColis > 0) {
        $definition = ConfigurationLivraison::definitionPour($pdo, $entrepriseId, $entreprise['activite'] ?? null);
        $nature = in_array($definition['unite']['nature'], ['colis', 'bac', 'palette', 'contenant'], true) ? $definition['unite']['nature'] : 'colis';
        if (!empty($definition['modules']['signalements'])) {
            foreach (ConfigurationLivraison::zones(new LivraisonsRepository($pdo, $entrepriseId), $definition) as $zone) {
                if (!empty($zone['actif'])) {
                    $zonesActives[(string) $zone['code']] = true;
                }
            }
        }
    }
    $colisCrees = 0;
    $colisDoublons = [];
    $colisSansPoint = [];
    $lieux = new LieuxRepository($pdo, $entrepriseId);
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $cleNom = static fn (string $nom): string => Abbreviations::normalize($nom);
    $crees = [];
    $reutilises = [];
    $archives = [];
    $modifiees = [];

    $pdo->beginTransaction();
    try {
        // V1.7 : un import qui dépasse la limite est refusé en entier (transaction annulée).
        $ligneForfait = Limites::verrou($pdo, $entrepriseId);
        $pointsAvant = Limites::nombrePoints($pdo, $entrepriseId);
        // Lieu déjà présent : même nom à moins de 100 m. Jamais dupliqué, jamais écrasé.
        $connus = [];
        foreach ($lieux->list() as $lieu) {
            $connus[$cleNom((string) $lieu['nom'])][] = [
                'id' => (string) $lieu['id'], 'lat' => (float) $lieu['lat'], 'lng' => (float) $lieu['lng'],
                'archive' => !empty($lieu['archive']),
            ];
        }
        $parTournee = [];
        foreach ($lignes as $ligne) {
            $donnees = $ligne['lieu'];
            $cle = $cleNom($donnees['nom']);
            $trouve = null;
            foreach ($connus[$cle] ?? [] as $candidat) {
                if (AddressSearchService::distanceMeters($candidat['lat'], $candidat['lng'], $donnees['lat'], $donnees['lng']) < 100) {
                    $trouve = $candidat;
                    if (!$candidat['archive']) {
                        break;
                    }
                }
            }
            if ($trouve !== null && $trouve['archive']) {
                $archives[$trouve['id']] = true;
                foreach ($ligne['colis'] as $colis) {
                    $code = is_array($colis) && is_string($colis['code'] ?? null) ? mb_substr(trim((string) preg_replace('/[\x00-\x1F\x7F]+/', '', $colis['code'])), 0, 64) : '';
                    if ($code !== '') {
                        $colisSansPoint[] = $code;
                    }
                }
                continue;
            }
            if ($trouve === null) {
                $id = $lieux->save(['id' => null, ...$donnees]);
                $connus[$cle][] = ['id' => $id, 'lat' => $donnees['lat'], 'lng' => $donnees['lng'], 'archive' => false];
                $crees[$id] = true;
            } else {
                $id = $trouve['id'];
                if (!isset($crees[$id])) {
                    $reutilises[$id] = true;
                }
            }
            foreach ($ligne['colis'] as $colis) {
                if (!is_array($colis)) {
                    continue;
                }
                $code = is_string($colis['code'] ?? null) ? trim((string) preg_replace('/[\x00-\x1F\x7F]+/', '', $colis['code'])) : '';
                $code = mb_substr(CodePalette::normaliser($code, $nature), 0, 64);
                $zone = is_string($colis['zone'] ?? null) && isset($zonesActives[$colis['zone']]) ? $colis['zone'] : null;
                if ($zonesActives !== [] && $zone === null) {
                    // Sans zone reconnue, l'écran l'a montrée en erreur : rien n'est classé au hasard.
                    continue;
                }
                if ($code === '') {
                    $code = $unites->codeSuivant($dateColis);
                } elseif ($unites->parCode($dateColis, $code) !== null) {
                    $colisDoublons[] = $code;
                    continue;
                }
                $libelle = is_string($colis['libelle'] ?? null) ? mb_substr(trim($colis['libelle']), 0, 160) : '';
                $unites->creer([
                    'lieu_id' => $id,
                    'date' => $dateColis,
                    'code' => $code,
                    'libelle' => $libelle !== '' ? $libelle : null,
                    'poids_g' => is_numeric($colis['poids_g'] ?? null) ? max(0, min(100000000, (int) $colis['poids_g'])) : null,
                    'source' => 'import',
                    'nature' => $nature,
                    'zone' => $zone,
                    'surveille' => $zone !== null && !empty($colis['surveille']),
                ]);
                $colisCrees++;
            }
            if ($ligne['tournee'] !== null) {
                $parTournee[mb_strtolower($ligne['tournee'])]['nom'] ??= $ligne['tournee'];
                $parTournee[mb_strtolower($ligne['tournee'])]['lieux'][$id] = true;
            }
        }

        // Ajout en fin de tournée type, sans toucher aux points déjà là.
        $existantes = [];
        foreach ($tourtypes->list() as $tournee) {
            $existantes[mb_strtolower(trim((string) $tournee['nom']))] ??= (string) $tournee['id'];
        }
        Limites::verifierPoints($pdo, $entrepriseId, $ligneForfait, count($crees), true, $pointsAvant);
        foreach ($parTournee as $cle => $groupe) {
            $tourneeId = $existantes[$cle] ?? null;
            $nouvelle = $tourneeId === null;
            if ($nouvelle) {
                $tourneeId = Repository::uuid();
                $tourtypes->create($tourneeId, $groupe['nom']);
            }
            $verrou = $pdo->prepare('SELECT id FROM tournees_types WHERE entreprise_id = ? AND id = ? FOR UPDATE');
            $verrou->execute([$entrepriseId, $tourneeId]);
            $lecture = $pdo->prepare('SELECT lieu_id, position, archive FROM tournees_types_lieux WHERE tournee_type_id = ?');
            $lecture->execute([$tourneeId]);
            $presents = [];
            $position = -1;
            foreach ($lecture->fetchAll(\PDO::FETCH_ASSOC) as $rang) {
                $presents[(string) $rang['lieu_id']] = !empty($rang['archive']);
                $position = max($position, (int) $rang['position']);
            }
            $ajout = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)');
            $reactivation = $pdo->prepare('UPDATE tournees_types_lieux SET archive = 0 WHERE tournee_type_id = ? AND lieu_id = ?');
            $arretsAvant = count(array_filter($presents, static fn (bool $archive): bool => !$archive));
            foreach (array_keys($groupe['lieux']) as $lieuId) {
                $lieuId = (string) $lieuId;
                if (!isset($presents[$lieuId])) {
                    $ajout->execute([$tourneeId, $lieuId, ++$position]);
                } elseif ($presents[$lieuId]) {
                    $reactivation->execute([$tourneeId, $lieuId]);
                } else {
                    continue;
                }
                $modifiees[$tourneeId] = ['nom' => $groupe['nom'], 'nouvelle' => $nouvelle];
            }
            Limites::verifierAjoutArrets($ligneForfait, $arretsAvant, Limites::arretsTourneeType($pdo, (string) $tourneeId));
        }
        $pdo->commit();
    } catch (\Throwable $erreur) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $erreur;
    }

    // Comme tourtypes.save : les chauffeurs affectés à une tournée modifiée sont prévenus.
    try {
        $notifications = new NotificationService(new NotificationsRepository($pdo, $entrepriseId));
        $affectations = $pdo->prepare(
            "SELECT id, chauffeur_id, date FROM affectations
             WHERE entreprise_id = ? AND tournee_type_id = ? AND statut = 'prevue' AND date >= CURDATE()"
        );
        foreach ($modifiees as $tourneeId => $tournee) {
            if ($tournee['nouvelle']) {
                continue;
            }
            $affectations->execute([$entrepriseId, (string) $tourneeId]);
            foreach ($affectations->fetchAll(\PDO::FETCH_ASSOC) as $aff) {
                $notifications->notifier((string) $aff['chauffeur_id'], 'modifiee', (string) $aff['id'], (string) $aff['date'], $tournee['nom']);
            }
        }
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'places.import : échec notification post-commit', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    Response::success([
        'crees' => count($crees),
        'reutilises' => count($reutilises),
        'archives_ignores' => count($archives),
        'tournees' => count($modifiees),
        'colis_crees' => $colisCrees,
        'colis_doublons' => $colisDoublons,
        'colis_sans_point' => $colisSansPoint,
    ]);
});
