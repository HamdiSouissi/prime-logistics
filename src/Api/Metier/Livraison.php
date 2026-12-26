<?php
declare(strict_types=1);

use PrimeLogistics\Services\Livraison\AlerteBureau;
use PrimeLogistics\Services\Livraison\BordereauService;
use PrimeLogistics\Services\Livraison\ReservesLivraison;
use PrimeLogistics\Services\Livraison\AttenteBureau;
use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\ChargementsRepository;
use PrimeLogistics\Repositories\ConsignesRepository;
use PrimeLogistics\Repositories\ElementVerrouilleException;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\MediasRepository;
use PrimeLogistics\Repositories\PreparationsRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SignalementsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\UnitesRepository;
use PrimeLogistics\Services\StatutTourneeService;
use PrimeLogistics\Support\Logger;
use PrimeLogistics\Services\Livraison\Activites;
use PrimeLogistics\Services\Livraison\Blocs\CompteurListe;
use PrimeLogistics\Services\Livraison\Blocs\Mesure;
use PrimeLogistics\Services\Livraison\Blocs\Registre;
use PrimeLogistics\Services\Livraison\ChangementActivite;
use PrimeLogistics\Services\Livraison\ConfigurationLivraison;
use PrimeLogistics\Services\Livraison\Definitions\Pharmacie;
use PrimeLogistics\Services\Livraison\MoteurProtocole;
use PrimeLogistics\Services\Livraison\Protocoles;

/**
 * V1.4 — API métier : livraison & preuves (configuration, protocoles, chargement, livraisons, fiches).
 */

$livraisonFuseau = static fn (): \DateTimeZone => new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'));

$livraisonDateSql = static function (mixed $brut, ?\DateTimeZone $tz = null) use ($livraisonFuseau): ?string {
    if (!is_string($brut) || trim($brut) === '') {
        return null;
    }
    try {
        return (new \DateTimeImmutable(trim($brut)))->setTimezone($tz ?? $livraisonFuseau())->format('Y-m-d H:i:s');
    } catch (\Throwable) {
        return null;
    }
};

$livraisonUuidValide = static function (mixed $val): ?string {
    if (!is_string($val)) {
        return null;
    }
    $clean = strtolower(trim($val));

    return preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $clean) === 1
        ? $clean
        : null;
};

$livraisonConstruireConfig = static function (\PDO $pdo, string $entrepriseId, string $forfait = 'interne', bool $admin = false): array {
    $config = ConfigurationLivraison::pour($pdo, $entrepriseId, $forfait, $admin);
    if ($config === null) {
        Response::error('COMPANY_NOT_FOUND', 'Entreprise introuvable.', 404);
    }

    return $config;
};

$livraisonValiderMedias = static function (mixed $rawMedias) use ($livraisonDateSql, $livraisonUuidValide): array {
    if (!is_array($rawMedias)) {
        return [];
    }
    $medias = [];
    foreach ($rawMedias as $m) {
        if (!is_array($m)) {
            continue;
        }
        $id = $livraisonUuidValide($m['id'] ?? null);
        $etape = is_string($m['etape'] ?? null) ? mb_substr(trim((string) $m['etape']), 0, 10) : '';
        $action = is_string($m['action'] ?? null) ? mb_substr(trim((string) $m['action']), 0, 40) : '';
        $type = ($m['type'] ?? null) === 'signature' ? 'signature' : 'photo';
        $prisLe = $livraisonDateSql($m['pris_le'] ?? null) ?? date('Y-m-d H:i:s');
        if ($id === null || $etape === '' || $action === '') {
            continue;
        }
        $temp = null;
        if (isset($m['temperature']) && $m['temperature'] !== '' && is_numeric($m['temperature'])) {
            $t = round((float) $m['temperature'], 1);
            if ($t >= -30.0 && $t <= 30.0) {
                $temp = $t;
            }
        }
        $lat = isset($m['lat']) && is_numeric($m['lat']) ? round((float) $m['lat'], 7) : null;
        $lng = isset($m['lng']) && is_numeric($m['lng']) ? round((float) $m['lng'], 7) : null;

        $medias[] = [
            'id' => $id,
            'etape' => $etape,
            'action' => $action,
            'type' => $type,
            'temperature' => $temp,
            'pris_le' => $prisLe,
            'lat' => $lat,
            'lng' => $lng,
        ];
    }

    return $medias;
};

// ------------------------------------------------------------ configuration ---

$router->register('livraison.config', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonConstruireConfig): void {
    $session = $sessionOuRefusee();
    $pdo = $pdoDeSession($session);
    Response::success($livraisonConstruireConfig(
        $pdo,
        (string) $session['entreprise_id'],
        (string) ($session['forfaitLigne']['forfait'] ?? 'interne'),
        (string) $session['utilisateur']['role'] === 'admin'
    ));
});

$router->register('activite.choisir', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonConstruireConfig): void {
    $session = $sessionOuRefusee(['admin']);
    $payload = $request->json();
    $activite = is_string($payload['activite'] ?? null) ? trim((string) $payload['activite']) : '';
    $forfait = (string) ($session['forfaitLigne']['forfait'] ?? 'interne');
    // Toute activité disponible se choisit, quel que soit le forfait.
    if (!Activites::disponible($activite)) {
        Response::error('INVALID_ACTIVITY', 'Type d’activité inconnu.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $nouvelle = Activites::pourEntreprise($pdo, $entrepriseId, $activite);
    $entreprises = new EntreprisesRepository($pdo, $entrepriseId);
    $entreprise = $entreprises->find();
    if ($entreprise === null) {
        Response::error('COMPANY_NOT_FOUND', 'Entreprise introuvable.', 404);
    }
    if ($activite === \PrimeLogistics\Services\Livraison\Definitions\Personnalise::CODE_ACTIVITE) {
        $stVer = $pdo->prepare('SELECT 1 FROM deroules_versions WHERE entreprise_id = ? LIMIT 1');
        $stVer->execute([$entrepriseId]);
        if ($stVer->fetchColumn() === false) {
            Response::error('DEROULE_NON_PUBLIE', 'Publiez d’abord votre déroulé.', 409);
        }
    }
    $change = (string) ($entreprise['activite'] ?? '') !== $activite;

    if ($change) {
        $st = $pdo->prepare("SELECT 1 FROM tournees WHERE entreprise_id = ? AND statut = 'en_cours' LIMIT 1");
        $st->execute([$entrepriseId]);
        if ($st->fetchColumn() !== false) {
            Response::error('TOURNEES_EN_COURS', 'Une tournée est en cours. Changez d’activité une fois toutes les tournées terminées.', 409);
        }
    }

    Repository::enTransaction($pdo, static function () use ($pdo, $entrepriseId, $entreprises, $entreprise, $activite, $change): void {
        $repo = new LivraisonsRepository($pdo, $entrepriseId);
        $repo->verrouillerEntreprise();
        if ($change) {
            ChangementActivite::appliquer($pdo, $entreprise, $activite);
        }
        $entreprises->definirActivite($activite);
        $repo->initialiserProtocoles($activite);
        $repo->rattacherTypesPoints($activite);
    });

    $maj = $entreprises->find();
    Response::success($livraisonConstruireConfig($pdo, $entrepriseId, $forfait, true) + ['reglages' => [
        'dureeMagasinMin' => (int) ($maj['duree_magasin_min'] ?? 20),
        'dureeBoutiqueMin' => (int) ($maj['duree_boutique_min'] ?? 10),
    ]]);
});

/** Protocoles de l'activité courante, dans l'ordre chargement, magasin, boutique, retour, avec leur titre. */
$livraisonProtocolesActivite = static function (\PDO $pdo, string $entrepriseId, LivraisonsRepository $repo, ?string $activite): array {
    $def = Activites::pourEntreprise($pdo, $entrepriseId, $activite);
    $actifs = $repo->protocolesActifs();
    $titres = [
        'chargement' => 'Chargement au dépôt',
        'magasin' => $def['types']['magasin']['nom'],
        'boutique' => $def['types']['boutique']['nom'],
        'retour' => 'Déchargement au dépôt',
    ];
    $liste = [];
    foreach ($titres as $cle => $titre) {
        $code = (string) ($def['protocoles'][$cle] ?? '');
        if ($code === '') {
            continue;
        }
        // Un même protocole pour les deux types de points : un seul bloc, au titre commun.
        if (isset($liste[$code])) {
            $liste[$code]['titre'] .= ' et ' . $titre;
            continue;
        }
        $liste[$code] = isset($actifs[$code]) ? $actifs[$code] + ['titre' => $titre, 'type' => $cle] : null;
    }

    return $liste;
};

/**
 * V1.7.0.3 — Zones envoyées par l'écran des réglages : validées, jamais supprimées.
 * Une zone connue garde son code ; une zone absente de l'envoi est seulement désactivée.
 *
 * @param list<array<string, mixed>> $actuelles
 * @return list<array{code: string, libelle: string, min: int, max: int, actif: bool}>
 */
$livraisonZones = static function (mixed $brutes, array $actuelles): array {
    if (!is_array($brutes)) {
        Response::error('INVALID_ZONES', 'Zones illisibles.', 400);
    }
    $connues = array_column($actuelles, null, 'code');
    $zones = [];
    $noms = [];
    $codes = [];
    foreach ($brutes as $brut) {
        $libelle = is_array($brut) && is_string($brut['libelle'] ?? null)
            ? trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $brut['libelle'])) : '';
        if ($libelle === '' || mb_strlen($libelle) > 40) {
            Response::error('INVALID_ZONES', 'Chaque zone porte un nom de 1 à 40 caractères.', 400);
        }
        if (isset($noms[mb_strtolower($libelle)])) {
            Response::error('INVALID_ZONES', 'Zone en double : ' . $libelle, 400);
        }
        $noms[mb_strtolower($libelle)] = true;
        $min = $brut['min'] ?? null;
        $max = $brut['max'] ?? null;
        if (!is_numeric($min) || !is_numeric($max) || (float) $min != (int) $min || (float) $max != (int) $max
            || $min < -40 || $max > 40 || (int) $min >= (int) $max) {
            Response::error('INVALID_ZONES', 'Plage invalide : des degrés entiers de −40 à 40, le minimum sous le maximum.', 400);
        }
        $code = is_string($brut['code'] ?? null) && isset($connues[$brut['code']]) && !isset($codes[$brut['code']]) ? $brut['code'] : null;
        if ($code === null) {
            for ($n = 1; isset($connues['zone' . $n]) || isset($codes['zone' . $n]); $n++) {
            }
            $code = 'zone' . $n;
        }
        $codes[$code] = true;
        $zones[] = ['code' => $code, 'libelle' => $libelle, 'min' => (int) $min, 'max' => (int) $max, 'actif' => !empty($brut['actif'])];
    }
    foreach ($connues as $code => $zone) {
        if (!isset($codes[$code])) {
            $zones[] = ['actif' => false] + $zone;
        }
    }
    if (count($zones) > 6) {
        Response::error('INVALID_ZONES', 'Six zones au plus.', 400);
    }
    if (!array_filter($zones, static fn (array $z): bool => !empty($z['actif']))) {
        Response::error('INVALID_ZONES', 'Gardez au moins une zone active.', 400);
    }

    return $zones;
};

$router->register('protocoles.parametres', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonProtocolesActivite): void {
    $session = $sessionOuRefusee(['admin']);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    if ($entreprise === null) {
        Response::error('COMPANY_NOT_FOUND', 'Entreprise introuvable.', 404);
    }
    $activite = $entreprise['activite'] ?? null;
    $definition = Activites::pourEntreprise($pdo, $entrepriseId, $activite);
    if (is_string($activite) && $activite !== '') {
        $motifsEchec = ConfigurationLivraison::motifsEchecPersonnalises($pdo, $entrepriseId, $activite);
        if ($motifsEchec !== null) {
            $definition['motifs_echec'] = $motifsEchec;
        }
    }
    $repo = new LivraisonsRepository($pdo, $entrepriseId);

    Response::success([
        'activite' => $activite,
        'activite_def' => $definition,
        'protocoles' => $livraisonProtocolesActivite($pdo, $entrepriseId, $repo, $activite),
        'motifs_bl' => Protocoles::motifsPourEntreprise($entreprise, $pdo),
        'photos_conservation_j' => (int) ($entreprise['photos_conservation_j'] ?? 90),
    ] + (empty($definition['conservation_longue']) ? [] : [
        'zones' => ConfigurationLivraison::zones($repo, $definition),
        'fiches_conservation_ans' => (int) ($entreprise['fiches_conservation_ans'] ?? 5),
    ]));
});

$router->register('protocoles.parametres.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonProtocolesActivite, $livraisonZones): void {
    $session = $sessionOuRefusee(['admin']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    if ($entreprise === null) {
        Response::error('COMPANY_NOT_FOUND', 'Entreprise introuvable.', 404);
    }
    if (($entreprise['activite'] ?? null) === null) {
        Response::error('ACTIVITY_NOT_SET', 'Choisissez d’abord un type d’activité.', 409);
    }

    // 1. Validation de photos_conservation_j
    $conservation = (int) ($payload['photos_conservation_j'] ?? ($entreprise['photos_conservation_j'] ?? 90));
    if (!in_array($conservation, Protocoles::CONSERVATIONS_AUTORISEES, true)) {
        Response::error('INVALID_RETENTION', 'Durée de conservation invalide.', 400);
    }

    // 2. Validation des motifs_bl
    $rawMotifs = $payload['motifs_bl'] ?? Protocoles::motifsPourEntreprise($entreprise);
    if (!is_array($rawMotifs)) {
        Response::error('INVALID_MOTIFS', 'Liste de motifs invalide.', 400);
    }
    $motifs = [];
    $vus = [];
    foreach ($rawMotifs as $rawM) {
        if (!is_string($rawM)) {
            Response::error('INVALID_MOTIFS', 'Motif invalide.', 400);
        }
        $propre = trim((string) preg_replace('/[\r\n\t\x00-\x1F\x7F]+/', ' ', $rawM));
        $len = mb_strlen($propre, 'UTF-8');
        if ($len < 1 || $len > 40) {
            Response::error('INVALID_MOTIFS', 'Chaque motif doit faire entre 1 et 40 caractères.', 400);
        }
        if (mb_strtolower($propre, 'UTF-8') === mb_strtolower(Protocoles::MOTIF_RESERVE, 'UTF-8')) {
            Response::error('RESERVED_MOTIF', 'Le motif « Ajouté sur place » est réservé.', 400);
        }
        $cle = mb_strtolower($propre, 'UTF-8');
        if (isset($vus[$cle])) {
            Response::error('DUPLICATE_MOTIF', 'Motif en double : ' . $propre, 400);
        }
        $vus[$cle] = true;
        if ($cle === 'autre') {
            continue;
        }
        $motifs[] = $propre;
    }
    // Motifs protégés de l'activité : toujours présents, comme « Autre ».
    foreach (Activites::pourEntreprise($pdo, $entrepriseId, $entreprise['activite'])['motifs_proteges'] as $protege) {
        if (!isset($vus[mb_strtolower($protege, 'UTF-8')])) {
            $motifs[] = $protege;
        }
    }
    $motifs[] = 'Autre';
    if (count($motifs) < 1 || count($motifs) > 12) {
        Response::error('INVALID_MOTIFS', 'Nombre de motifs autorisé : 1 à 12.', 400);
    }

    // 3. Réglages portés par la définition : seuils, photo du thermomètre et contenants.
    $seuils = [];
    foreach (is_array($payload['seuils'] ?? null) ? $payload['seuils'] : [] as $code => $seuil) {
        if (!is_numeric($seuil) || (float) $seuil < Mesure::SEUIL_MIN || (float) $seuil > Mesure::SEUIL_MAX) {
            Response::error('INVALID_THRESHOLD', 'Le seuil doit être compris entre −40 et 25 °C.', 400);
        }
        $seuils[(string) $code] = round((float) $seuil, 1);
    }
    $contenants = null;
    if (array_key_exists('contenants', $payload) && is_array($payload['contenants'])) {
        // Un article sans retour (« Perdues ») est caché des réglages mais compte dans la liste.
        $sansRetour = [];
        $codesCourants = Activites::codesProtocoles((string) $entreprise['activite']);
        foreach ((new LivraisonsRepository($pdo, $entrepriseId))->protocolesActifs() as $code => $proto) {
            if (!in_array($code, $codesCourants, true)) {
                continue;
            }
            foreach ($proto['definition']['etapes'] as $etape) {
                foreach ($etape['actions'] as $action) {
                    foreach (($action['bloc'] ?? '') === 'compteur_liste' ? $action['articles'] ?? [] : [] as $article) {
                        if (!empty($article['sans_retour'])) {
                            $sansRetour[(string) $article['code']] = (string) $article['libelle'];
                        }
                    }
                }
            }
        }
        if ($sansRetour !== []) {
            $visibles = array_filter($payload['contenants'], static fn (mixed $c): bool => !is_array($c)
                || !is_string($c['code'] ?? null) || !isset($sansRetour[$c['code']]));
            foreach ($visibles as $brut) {
                $nom = is_array($brut) && is_string($brut['libelle'] ?? null) ? mb_strtolower(trim($brut['libelle'])) : '';
                foreach ($sansRetour as $libelle) {
                    if ($nom === mb_strtolower($libelle)) {
                        Response::error('DUPLICATE_CONTAINER', 'Ce support existe déjà : ' . $libelle, 400);
                    }
                }
            }
            if (count($visibles) + count($sansRetour) > CompteurListe::ARTICLES_MAX) {
                Response::error('INVALID_CONTAINERS', 'Douze supports au plus, « ' . implode(' », « ', $sansRetour) . ' » compris', 400);
            }
        }
    }
    if (array_key_exists('contenants', $payload)) {
        if (!is_array($payload['contenants']) || count($payload['contenants']) > CompteurListe::ARTICLES_MAX) {
            Response::error('INVALID_CONTAINERS', 'Douze contenants au plus.', 400);
        }
        $contenants = [];
        $libelles = [];
        foreach ($payload['contenants'] as $brut) {
            $libelle = is_array($brut) && is_string($brut['libelle'] ?? null)
                ? trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $brut['libelle'])) : '';
            if ($libelle === '' || mb_strlen($libelle) > 40) {
                Response::error('INVALID_CONTAINERS', 'Chaque contenant porte un nom de 1 à 40 caractères.', 400);
            }
            if (isset($libelles[mb_strtolower($libelle)])) {
                Response::error('DUPLICATE_CONTAINER', 'Contenant en double : ' . $libelle, 400);
            }
            $libelles[mb_strtolower($libelle)] = true;
            $contenants[] = ['code' => is_string($brut['code'] ?? null) ? $brut['code'] : '', 'libelle' => $libelle, 'actif' => !empty($brut['actif'])];
        }
    }

    // 4. Activité à zones : plages, contrôles, bacs surveillés et conservation des fiches.
    $definitionActivite = Activites::pourEntreprise($pdo, $entrepriseId, $entreprise['activite']);
    $repo = new LivraisonsRepository($pdo, $entrepriseId);
    $zones = array_key_exists('zones', $payload)
        ? $livraisonZones($payload['zones'], ConfigurationLivraison::zones($repo, $definitionActivite)) : null;
    $controles = [];
    foreach (is_array($payload['controles'] ?? null) ? $payload['controles'] : [] as $cle => $valeur) {
        $controles[(string) $cle] = (bool) $valeur;
    }
    $fiches = null;
    if (!empty($definitionActivite['conservation_longue']) && array_key_exists('fiches_conservation_ans', $payload)) {
        $fiches = (int) $payload['fiches_conservation_ans'];
        if (!in_array($fiches, [5, 6, 8, 10], true)) {
            Response::error('INVALID_RETENTION', 'Durée de conservation invalide.', 400);
        }
    }

    // Palettes : seuil d'attente et types de réserve.
    $attente = null;
    if (is_array($payload['attente'] ?? null)) {
        $minutes = $payload['attente']['alerte_min'] ?? null;
        if (!is_int($minutes) || $minutes < 15 || $minutes > 180 || $minutes % 5 !== 0) {
            Response::error('INVALID_THRESHOLD', 'Le seuil d’attente va de 15 à 180 minutes, par pas de 5.', 400);
        }
        $attente = ['alerte_min' => $minutes, 'sur_fiche' => !empty($payload['attente']['sur_fiche'])];
    }
    $reserves = null;
    if (is_array($payload['reserves'] ?? null)) {
        $types = [];
        $libellesTypes = [];
        foreach (is_array($payload['reserves']['types'] ?? null) ? $payload['reserves']['types'] : [] as $brut) {
            $libelle = is_array($brut) && is_string($brut['libelle'] ?? null)
                ? trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $brut['libelle'])) : '';
            if ($libelle === '' || mb_strlen($libelle) > 40 || isset($libellesTypes[mb_strtolower($libelle)])) {
                Response::error('INVALID_TYPES', 'Chaque type de réserve porte un nom unique de 1 à 40 caractères.', 400);
            }
            $libellesTypes[mb_strtolower($libelle)] = true;
            $code = is_string($brut['code'] ?? null) && preg_match('/^[a-z0-9_]{1,40}$/', $brut['code']) === 1 ? $brut['code'] : '';
            if ($code === '') {
                $base = trim((string) preg_replace('/[^a-z0-9]+/', '_', strtolower((string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $libelle))), '_');
                $base = substr($base !== '' ? $base : 'type', 0, 34);
                $code = $base;
                for ($n = 2; in_array($code, array_column($types, 'code'), true); $n++) {
                    $code = $base . '_' . $n;
                }
            }
            $types[$code] = ['code' => $code, 'libelle' => $libelle, 'actif' => true];
        }
        // « Autre » reste toujours proposé, en dernier.
        unset($types['autre']);
        $types['autre'] = ['code' => 'autre', 'libelle' => 'Autre', 'actif' => true];
        if (count($types) > 12) {
            Response::error('INVALID_TYPES', 'Douze types de réserve au plus.', 400);
        }
        $reserves = [
            'types' => array_values($types),
            'photo_obligatoire' => !empty($payload['reserves']['photo_obligatoire']),
            'description_precise' => !empty($payload['reserves']['description_precise']),
        ];
    }

    // Collecte : réglages d'enlèvement, bordereau, déchargement au dépôt et motifs d'échec par activité.
    $collecte = is_array($payload['collecte'] ?? null) ? $payload['collecte'] : null;
    $motifsEchec = null;
    if (array_key_exists('motifs_echec', $payload)) {
        if (!is_array($payload['motifs_echec'])) {
            Response::error('INVALID_MOTIFS', 'Liste de motifs d’échec invalide.', 400);
        }
        $actuels = ConfigurationLivraison::motifsEchecPersonnalises($pdo, $entrepriseId, (string) $entreprise['activite'])
            ?? ($definitionActivite['motifs_echec'] ?? []);
        $parLabel = [];
        $parId = [];
        foreach ($actuels as $m) {
            if (is_string($m['id'] ?? null) && is_string($m['label'] ?? null)) {
                $parLabel[mb_strtolower(trim($m['label']), 'UTF-8')] = $m['id'];
                $parId[$m['id']] = true;
            }
        }
        $propresEchec = [];
        $vusEchec = [];
        $codesEchec = [];
        foreach ($payload['motifs_echec'] as $brut) {
            $lib = is_array($brut) && is_string($brut['label'] ?? null)
                ? trim((string) preg_replace('/[\r\n\t\x00-\x1F\x7F]+/', ' ', $brut['label']))
                : (is_string($brut) ? trim((string) preg_replace('/[\r\n\t\x00-\x1F\x7F]+/', ' ', $brut)) : '');
            if ($lib === '' || mb_strlen($lib, 'UTF-8') > 40) {
                Response::error('INVALID_MOTIFS', 'Chaque motif d’échec doit faire entre 1 et 40 caractères.', 400);
            }
            $cle = mb_strtolower($lib, 'UTF-8');
            if (isset($vusEchec[$cle])) {
                Response::error('DUPLICATE_MOTIF', 'Motif d’échec en double : ' . $lib, 400);
            }
            $vusEchec[$cle] = true;
            if ($cle === 'autre') {
                continue;
            }
            $id = is_array($brut) && is_string($brut['id'] ?? null) && preg_match('/^[a-z0-9_]{1,40}$/', $brut['id']) === 1
                ? $brut['id'] : ($parLabel[$cle] ?? '');
            if ($id === '' || $id === 'other' || isset($codesEchec[$id])) {
                $base = trim((string) preg_replace('/[^a-z0-9]+/', '_', strtolower((string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $lib))), '_');
                $base = substr($base !== '' ? $base : 'motif', 0, 34);
                $id = $base;
                for ($n = 2; $id === 'other' || isset($codesEchec[$id]) || isset($parId[$id]); $n++) {
                    $id = $base . '_' . $n;
                }
            }
            $codesEchec[$id] = true;
            $propresEchec[] = ['id' => $id, 'label' => $lib];
        }
        $propresEchec[] = ['id' => 'other', 'label' => 'Autre'];
        if (count($propresEchec) < 1 || count($propresEchec) > 10) {
            Response::error('INVALID_MOTIFS', 'Nombre de motifs d’échec autorisé : 1 à 10.', 400);
        }
        $motifsEchec = $propresEchec;
    }

    // 5. Mise à jour des protocoles modifiés (nouvelle version v + 1)
    $codesActivite = Activites::codesProtocoles((string) $entreprise['activite']);
    Repository::enTransaction($pdo, static function () use ($pdo, $entrepriseId, $entreprise, $repo, $payload, $motifs, $conservation, $seuils, $contenants, $codesActivite, $zones, $controles, $fiches, $attente, $reserves, $collecte, $motifsEchec): void {
        $repo->verrouillerEntreprise();
        // Relus après le verrou : une version créée entre-temps est prise en compte.
        $actifs = $repo->protocolesActifs(true);
        $obligatoires = is_array($payload['obligatoires'] ?? null) ? $payload['obligatoires'] : [];

        $utilises = $contenants === null || !ConsignesRepository::tablePresente($pdo)
            ? [] : (new ConsignesRepository($pdo, $entrepriseId))->codesUtilises();
        $photoThermo = array_key_exists('photo_thermometre', $payload) ? (bool) $payload['photo_thermometre'] : null;

        foreach ($actifs as $code => $proto) {
            // Les protocoles « Personnalisé » ne sont jamais modifiés par protocoles.parametres.save.
            if (\PrimeLogistics\Services\Livraison\Definitions\Personnalise::estCodeProtocole((string) $code)) {
                continue;
            }
            $courant = in_array($code, $codesActivite, true);
            $changements = is_array($obligatoires[$code] ?? null) ? $obligatoires[$code] : [];
            if ($courant && $photoThermo !== null) {
                $changements['photo_thermometre'] = $photoThermo;
            }
            $def = $proto['definition'];
            $modifie = false;
            if ($courant && $zones !== null && isset($def['zones'])) {
                $def = Pharmacie::avecZones($def, $zones);
            }
            foreach ($def['etapes'] as $eIdx => $etape) {
                foreach ($etape['actions'] as $aIdx => $action) {
                    $aCode = (string) ($action['code'] ?? '');
                    $bloc = (string) ($action['bloc'] ?? '');
                    if ($courant && $bloc === 'mesure' && isset($seuils[$aCode]) && abs($seuils[$aCode] - (float) ($action['seuil_max'] ?? 0)) > 0.01) {
                        $v = $seuils[$aCode];
                        $def['etapes'][$eIdx]['actions'][$aIdx]['seuil_max'] = floor($v) === $v ? (int) $v : $v;
                        $modifie = true;
                    }
                    if ($courant && $bloc === 'compteur_liste' && $contenants !== null) {
                        $articles = CompteurListe::fusionner($action['articles'] ?? [], $contenants, $utilises);
                        if ($articles != ($action['articles'] ?? [])) {
                            $def['etapes'][$eIdx]['actions'][$aIdx]['articles'] = $articles;
                            $modifie = true;
                        }
                    }
                    $voulu = $courant ? ($bloc === 'attente' ? $attente : ($bloc === 'reserves' ? $reserves : null)) : null;
                    foreach ($voulu ?? [] as $cle => $valeur) {
                        if (($action[$cle] ?? null) != $valeur) {
                            $def['etapes'][$eIdx]['actions'][$aIdx][$cle] = $valeur;
                            $modifie = true;
                        }
                    }
                    // Contrôles des activités à zones : une action devient facultative, jamais masquée.
                    if ($courant && isset($def['zones'])) {
                        $zoneAction = $bloc === 'mesure' && isset($action['zone']);
                        $regles = [
                            ['temperature_arret', $zoneAction && count($def['etapes']) > 1, 'obligatoire'],
                            ['photo_zone', $zoneAction, 'photo_obligatoire'],
                            ['scelle_bac', $bloc === 'scelles', 'obligatoire'],
                            ['qualite_receptionnaire', in_array($bloc, ['choix', 'texte'], true) && str_starts_with($aCode, 'qualite'), 'obligatoire'],
                            ['surveille_confirmation', $bloc === 'remise_surveillee', 'confirmation'],
                            ['surveille_signature', $bloc === 'remise_surveillee', 'signature'],
                        ];
                        foreach ($regles as [$cle, $concernee, $champ]) {
                            if ($concernee && isset($controles[$cle])) {
                                $def['etapes'][$eIdx]['actions'][$aIdx][$champ] = $controles[$cle];
                            }
                        }
                    }
                    if ($courant && $collecte !== null) {
                        if ($bloc === 'scan_unites' && ($action['mode'] ?? '') === 'enlevement') {
                            foreach (['scan_unites_attendues', 'imprevues'] as $cle) {
                                if (array_key_exists($cle, $collecte) && (bool) $collecte[$cle] !== !empty($action[$cle])) {
                                    $def['etapes'][$eIdx]['actions'][$aIdx][$cle] = (bool) $collecte[$cle];
                                    $modifie = true;
                                }
                            }
                        }
                        if ($bloc === 'scan_unites' && ($action['mode'] ?? '') === 'depot') {
                            if (array_key_exists('depot_obligatoire', $collecte) && (bool) $collecte['depot_obligatoire'] !== !empty($action['obligatoire'])) {
                                $def['etapes'][$eIdx]['actions'][$aIdx]['obligatoire'] = (bool) $collecte['depot_obligatoire'];
                                $modifie = true;
                            }
                            if (array_key_exists('prevenir_bureau', $collecte) && (bool) $collecte['prevenir_bureau'] !== !empty($action['prevenir_bureau'])) {
                                $def['etapes'][$eIdx]['actions'][$aIdx]['prevenir_bureau'] = (bool) $collecte['prevenir_bureau'];
                                $modifie = true;
                            }
                        }
                        if ($bloc === 'bordereau') {
                            foreach (['envoi_email', 'photos_pdf'] as $cle) {
                                if (array_key_exists($cle, $collecte) && (bool) $collecte[$cle] !== !empty($action[$cle])) {
                                    $def['etapes'][$eIdx]['actions'][$aIdx][$cle] = (bool) $collecte[$cle];
                                    $modifie = true;
                                }
                            }
                        }
                    }
                    if (!in_array($bloc, Protocoles::BLOCS_MODIFIABLES_OBLIGATOIRE, true)) {
                        continue;
                    }
                    if (array_key_exists($aCode, $changements)) {
                        $nouveau = (bool) $changements[$aCode];
                        $actuel = !empty($action['obligatoire']);
                        if ($nouveau !== $actuel) {
                            $def['etapes'][$eIdx]['actions'][$aIdx]['obligatoire'] = $nouveau;
                            $modifie = true;
                        }
                    }
                }
            }
            if ($modifie || (isset($def['zones']) && $def != $proto['definition'])) {
                Protocoles::valider($def);
                $repo->creerNouvelleVersion($code, (int) $proto['version'] + 1, $def, true);
            }
        }

        (new EntreprisesRepository($pdo, $entrepriseId))->saveParametresLivraison($motifs, $conservation, $fiches);
        if ($motifsEchec !== null) {
            $jsonEchec = json_encode($motifsEchec, JSON_UNESCAPED_UNICODE);
            $pdo->prepare(
                'INSERT INTO activites_reglages (entreprise_id, activite, motifs_echec) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE motifs_echec = VALUES(motifs_echec)'
            )->execute([$entrepriseId, (string) $entreprise['activite'], $jsonEchec]);
        }
    });

    $defRetour = Activites::pourEntreprise($pdo, $entrepriseId, $entreprise['activite']);
    $motifsEchecActifs = ConfigurationLivraison::motifsEchecPersonnalises($pdo, $entrepriseId, (string) $entreprise['activite']);
    if ($motifsEchecActifs !== null) {
        $defRetour['motifs_echec'] = $motifsEchecActifs;
    }

    Response::success([
        'activite' => $entreprise['activite'],
        'activite_def' => $defRetour,
        'protocoles' => $livraisonProtocolesActivite($pdo, $entrepriseId, $repo, $entreprise['activite']),
        'motifs_bl' => $motifs,
        'photos_conservation_j' => $conservation,
    ] + (empty($definitionActivite['conservation_longue']) ? [] : [
        'zones' => ConfigurationLivraison::zones($repo, $definitionActivite),
        'fiches_conservation_ans' => $fiches ?? (int) ($entreprise['fiches_conservation_ans'] ?? 5),
    ]));
});

// --------------------------------------------------------------- chargement ---

/**
 * V1.7.0.1 — Colis envoyés avec un chargement (`$arretId` nul) ou une livraison.
 * Une ligne douteuse est ignorée et journalisée, jamais refusée.
 */
$livraisonUnites = static function (\PDO $pdo, string $entrepriseId, mixed $unites, string $date, string $tourneeId, ?string $arretId, bool $echecAnnulable = false): array {
    if (!is_array($unites) || $unites === [] || !UnitesRepository::tablePresente($pdo)) {
        return [];
    }
    $lieux = [];
    $lieuArret = null;
    $st = $pdo->prepare('SELECT id, lieu_id FROM arrets WHERE entreprise_id = ? AND tournee_id = ? AND lieu_id IS NOT NULL');
    $st->execute([$entrepriseId, $tourneeId]);
    foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $arret) {
        if ($arretId === null) {
            $lieux[(string) $arret['lieu_id']] = true;
        } elseif ((string) $arret['id'] === $arretId) {
            $lieuArret = (string) $arret['lieu_id'];
            $lieux[$lieuArret] = true;
        }
    }
    $livreesIgnorees = [];
    $remisAilleurs = [];
    $zonesEcartees = [];
    $ignorees = (new UnitesRepository($pdo, $entrepriseId))->appliquerTerrain($unites, $date, $tourneeId, $arretId, $lieuArret, $lieux, $livreesIgnorees, $remisAilleurs, $echecAnnulable, $zonesEcartees);
    if ($zonesEcartees !== []) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('info', 'zone de bac différente à l’envoi', [
            'tournee' => $tourneeId, 'arret' => $arretId, 'codes' => array_slice($zonesEcartees, 0, 20),
        ]);
    }
    if ($remisAilleurs !== []) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('info', 'remis à un autre point', [
            'tournee' => $tourneeId, 'arret' => $arretId, 'codes' => array_slice($remisAilleurs, 0, 20),
        ]);
    }
    if ($ignorees !== []) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('warning', 'unités ignorées à l’envoi', [
            'tournee' => $tourneeId, 'arret' => $arretId, 'lignes' => array_slice($ignorees, 0, 20),
        ]);
    }

    return $livreesIgnorees;
};

$router->register('chargement.enregistrer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonDateSql, $livraisonUuidValide, $livraisonValiderMedias, $livraisonUnites): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $id = $livraisonUuidValide($payload['id'] ?? null);
    $tourneeId = $livraisonUuidValide($payload['tournee_id'] ?? null);
    $protocoleId = $livraisonUuidValide($payload['protocole_id'] ?? null);
    $typeCharg = ($payload['type'] ?? 'depart') === 'retour' ? 'retour' : 'depart';
    $statut = ($payload['statut'] ?? null) === 'valide' ? 'valide' : (($payload['statut'] ?? null) === 'en_cours' ? 'en_cours' : '');
    $debut = $livraisonDateSql($payload['debut'] ?? null);
    $fin = $livraisonDateSql($payload['fin'] ?? null);

    if ($id === null || $tourneeId === null || $protocoleId === null || $statut === '' || $debut === null) {
        Response::error('INVALID_CHARGEMENT', 'Données de chargement invalides.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) $session['utilisateur']['id'];

    $stmtTour = $pdo->prepare(
        'SELECT t.id, t.chauffeur_id, t.date, ' . TourneesRepository::SQL_NOM . ' AS tournee_nom
         FROM tournees t WHERE t.entreprise_id = ? AND t.id = ?'
    );
    $stmtTour->execute([$entrepriseId, $tourneeId]);
    $tournee = $stmtTour->fetch(\PDO::FETCH_ASSOC);
    if ($tournee === false) {
        Response::error('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if ((string) $tournee['chauffeur_id'] !== $userId) {
        Response::error('FORBIDDEN', 'Cette tournée ne vous appartient pas.', 403);
    }

    $livRepo = new LivraisonsRepository($pdo, $entrepriseId);
    $proto = $livRepo->trouverProtocoleParId($protocoleId);
    $codeProto = (string) ($proto['code'] ?? '');
    $protoOk = $proto !== null && ($typeCharg === 'retour'
        ? Activites::estProtocoleRetour($codeProto)
        : (Activites::estProtocoleChargement($codeProto) && !Activites::estProtocoleRetour($codeProto)));
    if (!$protoOk) {
        Response::error('PROTOCOL_NOT_FOUND', 'Protocole de chargement introuvable.', 404);
    }

    $chargRepo = new ChargementsRepository($pdo, $entrepriseId);
    $existant = $chargRepo->trouverParTournee($tourneeId, $typeCharg);
    if ($existant !== null) {
        if ((string) $existant['statut'] === 'valide' && $statut === 'en_cours') {
            Response::error('CHARGEMENT_VALIDE', 'Le chargement est déjà validé.', 409);
        }
        $id = (string) $existant['id'];
    } elseif ($chargRepo->trouverParId($id) !== null) {
        Response::error('CHARGEMENT_CONFLICT', 'Identifiant de chargement déjà utilisé.', 409);
    }

    $cagettes = [];
    if (is_array($payload['cagettes'] ?? null)) {
        $stmtArrets = $pdo->prepare('SELECT id FROM arrets WHERE entreprise_id = ? AND tournee_id = ?');
        $stmtArrets->execute([$entrepriseId, $tourneeId]);
        $arretsValides = array_flip(array_map('strval', $stmtArrets->fetchAll(\PDO::FETCH_COLUMN)));
        foreach ($payload['cagettes'] as $arretId => $nombre) {
            $aid = $livraisonUuidValide((string) $arretId);
            // V1.6 : un arrêt déplacé depuis a été recréé si le chauffeur y est vraiment allé (jamais de rejet d'une preuve).
            if ($aid !== null && !isset($arretsValides[$aid])
                && (new \PrimeLogistics\Services\DeplacementPointService($pdo, $entrepriseId))->recreerArretDeplace($aid, (string) $session['utilisateur']['id'])) {
                $arretsValides[$aid] = 0;
            }
            if ($aid !== null && isset($arretsValides[$aid]) && is_numeric($nombre)) {
                $cagettes[$aid] = max(0, min(65535, (int) $nombre));
            }
        }
    }

    // Seules les mesures du protocole sont gardées ; une valeur douteuse est retirée.
    $mesures = [];
    foreach ($proto['definition']['etapes'] ?? [] as $etape) {
        foreach ($etape['actions'] ?? [] as $action) {
            $code = (string) ($action['code'] ?? '');
            if (($action['bloc'] ?? '') === 'mesure' && is_array($payload['reponses'][$code] ?? null)) {
                $mesures[$code] = Mesure::nettoyer($action, array_intersect_key(
                    $payload['reponses'][$code],
                    ['valeur' => true, 'absent' => true, 'note' => true, 'pris_le' => true, 'media_id' => true]
                ));
            }
            if (($action['bloc'] ?? '') === 'case' && is_array($payload['reponses'][$code] ?? null)) {
                $mesures[$code] = ['coche' => !empty($payload['reponses'][$code]['coche']), 'le' => $livraisonDateSql($payload['reponses'][$code]['le'] ?? null)];
            }
        }
    }

    $medias = $livraisonValiderMedias($payload['medias'] ?? []);
    $prevenirBureauDepot = false;
    if ($typeCharg === 'retour') {
        foreach ($proto['definition']['etapes'] ?? [] as $etape) {
            foreach ($etape['actions'] ?? [] as $action) {
                if (($action['bloc'] ?? '') === 'scan_unites' && ($action['mode'] ?? '') === 'depot') {
                    $prevenirBureauDepot = !array_key_exists('prevenir_bureau', $action) || !empty($action['prevenir_bureau']);
                }
            }
        }
    }
    $ecartsIntrouvables = [];
    $auteurNom = (string) ($session['utilisateur']['nom'] ?? '');

    try {
        Repository::enTransaction($pdo, static function () use ($mesures, $chargRepo, $pdo, $entrepriseId, $id, $tourneeId, $typeCharg, $protocoleId, $debut, $fin, $statut, $cagettes, $payload, $tournee, $livraisonUnites, $livraisonUuidValide, $userId, $auteurNom, &$ecartsIntrouvables): void {
            $chargRepo->enregistrerInstantane([
                'id' => $id,
                'tournee_id' => $tourneeId,
                'type' => $typeCharg,
                'protocole_id' => $protocoleId,
                'debut' => $debut,
                'fin' => $statut === 'valide' ? ($fin ?? date('Y-m-d H:i:s')) : null,
                'statut' => $statut,
            ], $cagettes);
            if ($typeCharg === 'retour') {
                $unitesRepo = new UnitesRepository($pdo, $entrepriseId);
                $enAttente = is_array($payload['unites'] ?? null)
                    ? $unitesRepo->appliquerDepot($payload['unites'], $tourneeId)
                    : [];
                if ($enAttente !== []) {
                    $mesures['depot_attente'] = $enAttente;
                }
                if ($mesures !== []) {
                    $chargRepo->enregistrerReponses($id, $mesures);
                }
                if ($statut === 'valide' && is_array($payload['unites'] ?? null) && SignalementsRepository::tablePresente($pdo)) {
                    $sigRepo = SignalementsRepository::pourTournee($pdo, $entrepriseId, SignalementsRepository::FAMILLE_ECARTS);
                    $releveLe = $fin ?? date('Y-m-d H:i:s');
                    foreach ($payload['unites'] as $u) {
                        if (!is_array($u)) {
                            continue;
                        }
                        $etat = is_string($u['depot_etat'] ?? null) ? $u['depot_etat'] : '';
                        if (!in_array($etat, ['introuvable', 'remis_tiers'], true)) {
                            continue;
                        }
                        $ecartId = $livraisonUuidValide($u['ecart_id'] ?? null) ?? Repository::uuid();
                        if ($sigRepo->idPris($ecartId)) {
                            continue;
                        }
                        $code = is_string($u['code'] ?? null) ? mb_substr(trim($u['code']), 0, 64) : '';
                        $uniteDb = !empty($u['id']) ? $unitesRepo->trouver((string) $u['id']) : ($code !== '' ? $unitesRepo->parCode((string) $tournee['date'], $code) : null);
                        if ($uniteDb !== null && !empty($uniteDb['code'])) {
                            $code = (string) $uniteDb['code'];
                        }
                        $lieuId = $uniteDb['lieu_id'] ?? ($livraisonUuidValide($u['lieu_id'] ?? null));
                        $arretIdU = $uniteDb['arret_id'] ?? ($livraisonUuidValide($u['arret_id'] ?? null));
                        $lieuNom = null;
                        if ($lieuId !== null) {
                            $stL = $pdo->prepare('SELECT nom FROM lieux WHERE entreprise_id = ? AND id = ?');
                            $stL->execute([$entrepriseId, $lieuId]);
                            $lieuNom = $stL->fetchColumn() ?: null;
                        }
                        $note = is_string($u['depot_note'] ?? null) && trim($u['depot_note']) !== '' ? mb_substr(trim($u['depot_note']), 0, 200) : null;
                        $sigRepo->creer([
                            'id' => $ecartId,
                            'type' => 'ecart',
                            'moment' => 'depot',
                            'motif' => $etat,
                            'tournee_id' => $tourneeId,
                            'arret_id' => $arretIdU,
                            'lieu_id' => $lieuId,
                            'chauffeur_id' => $userId,
                            'chargement_id' => $id,
                            'lieu_nom' => $lieuNom,
                            'tournee_nom' => $tournee['tournee_nom'] ?? 'Tournée libre',
                            'chauffeur_nom' => $auteurNom !== '' ? $auteurNom : null,
                            'bacs' => json_encode($code !== '' ? [$code] : [], JSON_UNESCAPED_UNICODE),
                            'note' => $note,
                            'releve_le' => $releveLe,
                            'statut' => 'nouveau',
                        ]);
                        $sigRepo->ajouterSuivi($ecartId, 'signale', $auteurNom !== '' ? $auteurNom : null, $etat === 'introuvable' ? 'Signalée introuvable au dépôt' : 'Remise à un tiers');
                        if ($etat === 'introuvable') {
                            $ecartsIntrouvables[] = ['id' => $ecartId, 'code' => $code, 'lieu_nom' => $lieuNom, 'chauffeur_nom' => $auteurNom];
                        }
                    }
                }
            } else {
                if ($mesures !== []) {
                    $chargRepo->enregistrerReponses($id, $mesures);
                }
                $livraisonUnites($pdo, $entrepriseId, $payload['unites'] ?? null, (string) $tournee['date'], $tourneeId, null);
                // Envoi hors ligne reçu après la fin de tournée : ce qui reste chargé est à ramener.
                if (UnitesRepository::tablePresente($pdo)) {
                    $st = $pdo->prepare('SELECT statut FROM tournees WHERE entreprise_id = ? AND id = ? FOR UPDATE');
                    $st->execute([$entrepriseId, $tourneeId]);
                    if ($st->fetchColumn() === StatutTourneeService::TERMINEE) {
                        (new UnitesRepository($pdo, $entrepriseId))->ramenerNonRemis($tourneeId);
                    }
                }
            }
        });
    } catch (ElementVerrouilleException) {
        Response::error('CHARGEMENT_VALIDE', 'Le chargement est déjà validé.', 409);
    }

    if ($typeCharg === 'retour' && $prevenirBureauDepot && $ecartsIntrouvables !== []) {
        $nb = count($ecartsIntrouvables);
        $premier = $ecartsIntrouvables[0];
        $titre = $nb > 1
            ? $nb . ' unités introuvables · ' . $premier['code']
            : 'Unité introuvable · ' . $premier['code'];
        $corps = implode(' · ', array_filter([$premier['lieu_nom'], $premier['chauffeur_nom']]));
        AlerteBureau::envoyer(
            $pdo,
            $entrepriseId,
            $userId,
            (string) $premier['id'],
            $titre,
            $corps,
            '/?ecran=colis',
            'ecart-' . substr(str_replace('-', '', $id), 0, 12),
            static function () use ($pdo, $entrepriseId, $ecartsIntrouvables): void {
                $depot = new SignalementsRepository($pdo, $entrepriseId);
                foreach ($ecartsIntrouvables as $ec) {
                    $depot->ajouterSuivi((string) $ec['id'], 'prevenu', null, 'Bureau prévenu');
                }
            }
        );
    }

    $mediasRepo = new MediasRepository($pdo, $entrepriseId);
    if ($medias !== []) {
        $mediasRepo->declarerLot($medias, null, $id);
    }
    $mediasRepo->retirerNonRecusAbsents(null, $id, array_map(static fn (array $m): string => (string) $m['id'], $medias));

    Response::success(['id' => $id, 'statut' => $statut]);
});

// ---------------------------------------------------------------- livraison ---

$router->register('livraison.enregistrer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonDateSql, $livraisonUuidValide, $livraisonValiderMedias, $livraisonUnites): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $id = $livraisonUuidValide($payload['id'] ?? null);
    $arretId = $livraisonUuidValide($payload['arret_id'] ?? null);
    $protocoleId = $livraisonUuidValide($payload['protocole_id'] ?? null);
    $statut = ($payload['statut'] ?? null) === 'echec' ? 'echec' : (($payload['statut'] ?? null) === 'en_cours' ? 'en_cours' : '');
    $etapeCourante = is_string($payload['etape_courante'] ?? null) ? mb_substr(trim((string) $payload['etape_courante']), 0, 10) : '';
    $ouverteLe = $livraisonDateSql($payload['ouverte_le'] ?? null);

    if ($id === null || $arretId === null || $protocoleId === null || $statut === '' || $etapeCourante === '' || $ouverteLe === null) {
        Response::error('INVALID_DELIVERY', 'Données de livraison invalides.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) $session['utilisateur']['id'];

    $stmtArret = $pdo->prepare(
        'SELECT a.id, a.tournee_id, t.chauffeur_id, t.date
         FROM arrets a
         JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.id = ?'
    );
    $stmtArret->execute([$entrepriseId, $arretId]);
    $arret = $stmtArret->fetch(\PDO::FETCH_ASSOC);
    if ($arret === false) {
        // V1.6 : arrêt déplacé entre-temps — le terrain gagne, l'arrêt est recréé dans sa tournée d'origine.
        if ((new \PrimeLogistics\Services\DeplacementPointService($pdo, $entrepriseId))->recreerArretDeplace($arretId, $userId)) {
            $stmtArret->execute([$entrepriseId, $arretId]);
            $arret = $stmtArret->fetch(\PDO::FETCH_ASSOC);
        }
    }
    if ($arret === false) {
        Response::error('STOP_NOT_FOUND', 'Arrêt introuvable.', 404);
    }
    if ((string) $arret['chauffeur_id'] !== $userId) {
        Response::error('FORBIDDEN', 'Cet arrêt ne fait pas partie de vos tournées.', 403);
    }

    $repo = new LivraisonsRepository($pdo, $entrepriseId);
    $proto = $repo->trouverProtocoleParId($protocoleId);
    if ($proto === null) {
        Response::error('PROTOCOL_NOT_FOUND', 'Protocole introuvable.', 404);
    }

    $existante = $repo->trouverParArret($arretId);
    if ($existante !== null) {
        if ((string) $existante['statut'] === 'verrouillee') {
            Response::error('LIVRAISON_VERROUILLEE', 'La livraison est verrouillée et ne peut plus être modifiée.', 409);
        }
        $id = (string) $existante['id'];
    } elseif ($repo->trouverParId($id) !== null) {
        Response::error('DELIVERY_CONFLICT', 'Identifiant de livraison déjà utilisé.', 409);
    }

    $etapesValidees = [];
    if (is_array($payload['etapes_validees'] ?? null)) {
        foreach ($payload['etapes_validees'] as $e) {
            if (is_string($e) && $e !== '') {
                $etapesValidees[] = mb_substr($e, 0, 10);
            }
        }
        $etapesValidees = array_values(array_unique($etapesValidees));
    }

    $reponses = [];
    if (is_array($payload['reponses'] ?? null)) {
        foreach ($payload['reponses'] as $etape => $actions) {
            if (!is_string($etape) || !is_array($actions)) {
                continue;
            }
            $eCode = mb_substr($etape, 0, 10);
            foreach ($actions as $action => $valeur) {
                if (!is_string($action)) {
                    continue;
                }
                $reponses[$eCode][mb_substr($action, 0, 40)] = is_array($valeur) ? $valeur : ['valeur' => $valeur];
            }
        }
    }

    // Valeurs douteuses retirées et journalisées, sans jamais refuser la preuve.
    foreach ($proto['definition']['etapes'] ?? [] as $etape) {
        foreach ($etape['actions'] ?? [] as $action) {
            $e = (string) ($etape['code'] ?? '');
            $a = (string) ($action['code'] ?? '');
            $classe = Registre::classe((string) ($action['bloc'] ?? ''));
            if (!isset($reponses[$e][$a]) || $classe === null || !method_exists($classe, 'nettoyer')) {
                continue;
            }
            $propre = $classe::nettoyer($action, $reponses[$e][$a]);
            if ($propre != $reponses[$e][$a]) {
                (new Logger(__DIR__ . '/../../../storage/logs'))->log('warning', 'réponse corrigée à l’envoi', ['arret' => $arretId, 'action' => $a]);
                $reponses[$e][$a] = $propre;
            }
        }
    }

    $lignes = [];
    $sourcesAutorisees = ['scan', 'recherche', 'preparation', 'ajout'];
    if (is_array($payload['lignes'] ?? null)) {
        $pos = 0;
        foreach ($payload['lignes'] as $rawL) {
            if (!is_array($rawL)) {
                continue;
            }
            $lId = $livraisonUuidValide($rawL['id'] ?? null) ?? \PrimeLogistics\Repositories\Repository::uuid();
            $type = ($rawL['type'] ?? null) === 'perime' ? 'perime' : (($rawL['type'] ?? null) === 'bl' ? 'bl' : '');
            $libelle = is_string($rawL['libelle'] ?? null) ? mb_substr(trim((string) $rawL['libelle']), 0, 160) : '';
            if ($type === '' || $libelle === '') {
                continue;
            }
            $source = in_array($rawL['source'] ?? null, $sourcesAutorisees, true) ? (string) $rawL['source'] : 'ajout';
            $qteInit = isset($rawL['qte_initiale']) && is_numeric($rawL['qte_initiale']) ? max(0, min(65535, (int) $rawL['qte_initiale'])) : null;
            $qteFin = isset($rawL['qte_finale']) && is_numeric($rawL['qte_finale']) ? max(0, min(65535, (int) $rawL['qte_finale'])) : 0;
            $motif = is_string($rawL['motif'] ?? null) && trim((string) $rawL['motif']) !== '' ? mb_substr(trim((string) $rawL['motif']), 0, 60) : null;
            $note = is_string($rawL['note'] ?? null) && trim((string) $rawL['note']) !== '' ? mb_substr(trim((string) $rawL['note']), 0, 200) : null;
            $codeBarres = is_string($rawL['code_barres'] ?? null) && trim((string) $rawL['code_barres']) !== '' ? mb_substr(trim((string) $rawL['code_barres']), 0, 32) : null;

            $lignes[] = [
                'id' => $lId,
                'type' => $type,
                'produit_id' => $livraisonUuidValide($rawL['produit_id'] ?? null),
                'code_barres' => $codeBarres,
                'libelle' => $libelle,
                'qte_initiale' => $qteInit,
                'qte_finale' => $qteFin,
                'motif' => $motif,
                'note' => $note,
                'source' => $source,
                'position' => isset($rawL['position']) && is_numeric($rawL['position']) ? max(0, (int) $rawL['position']) : $pos,
            ];
            $pos++;
        }
    }

    $responsable = is_string($payload['responsable_nom'] ?? null) && trim((string) $payload['responsable_nom']) !== ''
        ? mb_substr(trim((string) $payload['responsable_nom']), 0, 120)
        : null;

    $medias = $livraisonValiderMedias($payload['medias'] ?? []);

    try {
        Repository::enTransaction($pdo, static function () use ($repo, $pdo, $entrepriseId, $id, $arretId, $arret, $protocoleId, $proto, $statut, $etapeCourante, $etapesValidees, $ouverteLe, $responsable, $reponses, $lignes, $payload, $livraisonUnites): void {
            $unitesEnvoyees = is_array($payload['unites'] ?? null) ? $payload['unites'] : null;
            if ($statut === 'en_cours' && is_array($payload['unites_retirees'] ?? null) && $payload['unites_retirees'] !== [] && UnitesRepository::tablePresente($pdo)) {
                $retireesMap = [];
                foreach ($payload['unites_retirees'] as $rid) {
                    if (is_string($rid)) {
                        $retireesMap[strtolower(trim($rid))] = true;
                    }
                }
                if ($unitesEnvoyees !== null && $retireesMap !== []) {
                    $unitesEnvoyees = array_values(array_filter(
                        $unitesEnvoyees,
                        static fn (mixed $u): bool => !is_array($u) || !isset($retireesMap[strtolower((string) ($u['id'] ?? ''))])
                    ));
                }
                (new UnitesRepository($pdo, $entrepriseId))->supprimerImprevuesCollecte($payload['unites_retirees'], $arretId);
            }
            $ignorees = $livraisonUnites($pdo, $entrepriseId, $unitesEnvoyees, (string) $arret['date'], (string) $arret['tournee_id'], $arretId, $statut === 'en_cours');
            // Colis remis mais ignorés : gardés dans la réponse du bloc, pour que le verrouillage passe.
            $dejaIgnorees = [];
            foreach ($repo->reponsesDe($id) as $row) {
                $valeur = json_decode((string) $row['valeur'], true);
                if (is_array($valeur['ignorees'] ?? null)) {
                    $dejaIgnorees[(string) $row['etape']][(string) $row['action']] = $valeur['ignorees'];
                }
            }
            foreach ($proto['definition']['etapes'] ?? [] as $etape) {
                foreach ($etape['actions'] ?? [] as $action) {
                    if (($action['bloc'] ?? '') !== 'scan_unites') {
                        continue;
                    }
                    $e = (string) $etape['code'];
                    $a = (string) $action['code'];
                    unset($reponses[$e][$a]['ignorees']);
                    $codes = array_values(array_unique([...($dejaIgnorees[$e][$a] ?? []), ...$ignorees]));
                    if ($codes !== []) {
                        $reponses[$e][$a]['ignorees'] = array_slice($codes, 0, 100);
                    }
                }
            }
            $repo->enregistrerInstantane([
                'id' => $id,
                'arret_id' => $arretId,
                'protocole_id' => $protocoleId,
                'protocole_version' => (int) $proto['version'],
                'statut' => $statut,
                'etape_courante' => $etapeCourante,
                'etapes_validees' => $etapesValidees,
                'ouverte_le' => $ouverteLe,
                'responsable_nom' => $responsable,
            ], $reponses, $lignes);
        });
    } catch (ElementVerrouilleException) {
        Response::error('LIVRAISON_VERROUILLEE', 'La livraison est verrouillée et ne peut plus être modifiée.', 409);
    }

    $mediasRepo = new MediasRepository($pdo, $entrepriseId);
    if ($medias !== []) {
        $mediasRepo->declarerLot($medias, $id, null);
    }
    $mediasRepo->retirerNonRecusAbsents($id, null, array_map(static fn (array $m): string => (string) $m['id'], $medias));

    AttenteBureau::verifier($pdo, $entrepriseId, $userId);
    Response::success(['id' => $id, 'statut' => $statut]);
});

$router->register('livraison.verrouiller', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonDateSql, $livraisonUuidValide): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $id = $livraisonUuidValide($payload['id'] ?? null);
    if ($id === null) {
        Response::error('INVALID_DELIVERY', 'Identifiant de livraison invalide.', 400);
    }
    $verrouilleLe = $livraisonDateSql($payload['verrouille_le'] ?? null) ?? date('Y-m-d H:i:s');

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) $session['utilisateur']['id'];

    $repo = new LivraisonsRepository($pdo, $entrepriseId);
    $livraison = $repo->trouverParId($id);
    if ($livraison === null) {
        Response::error('DELIVERY_NOT_FOUND', 'Livraison introuvable.', 404);
    }

    $stmtTour = $pdo->prepare(
        'SELECT t.chauffeur_id, t.date AS tournee_date, a.tournee_id, a.lieu_id, ' . TourneesRepository::SQL_NOM . ' AS tournee_nom
         FROM arrets a
         JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.id = ?'
    );
    $stmtTour->execute([$entrepriseId, $livraison['arret_id']]);
    $lien = $stmtTour->fetch(\PDO::FETCH_ASSOC);
    if ($lien === false || (string) $lien['chauffeur_id'] !== $userId) {
        Response::error('FORBIDDEN', 'Accès refusé à cette livraison.', 403);
    }

    if ((string) $livraison['statut'] === 'verrouillee') {
        $bExist = \PrimeLogistics\Repositories\BordereauxRepository::tablePresente($pdo)
            ? (new \PrimeLogistics\Repositories\BordereauxRepository($pdo, $entrepriseId))->parLivraison($id)
            : null;
        Response::success([
            'id' => $id,
            'statut' => 'verrouillee',
            'verrouille_le' => $livraison['verrouille_le'],
        ] + ($bExist !== null ? [
            'bordereau' => [
                'id' => (string) $bExist['id'],
                'numero' => (string) $bExist['numero'],
                'email' => $bExist['email'],
                'envoye_le' => $bExist['envoye_le'],
            ],
        ] : []));
    }

    $proto = $repo->trouverProtocoleParId((string) $livraison['protocole_id']);
    if ($proto === null) {
        Response::error('PROTOCOL_NOT_FOUND', 'Protocole introuvable.', 404);
    }

    $etapesValidees = json_decode((string) $livraison['etapes_validees'], true);
    if (!is_array($etapesValidees)) {
        $etapesValidees = [];
    }

    $reponses = [];
    foreach ($repo->reponsesDe($id) as $row) {
        $reponses[(string) $row['etape']][(string) $row['action']] = json_decode((string) $row['valeur'], true) ?: [];
    }
    $lignes = $repo->lignesDe($id);
    $mediasDeclares = (new MediasRepository($pdo, $entrepriseId))->idsDeclaresPourLivraison($id);

    $check = MoteurProtocole::verifierVerrouillage(
        $proto['definition'],
        $etapesValidees,
        $reponses,
        $lignes,
        [],
        $mediasDeclares,
        UnitesRepository::tablePresente($pdo) ? (new UnitesRepository($pdo, $entrepriseId))->deArret((string) $livraison['arret_id']) : []
    );

    if (!$check['ok']) {
        // Une livraison déjà terminée hors ligne avec une version antérieure du code (verrouille_le antérieur)
        // n'est pas refusée si seuls des bons de livraison facultatifs manquent de motif d'écart.
        $dateDeploiement = @filemtime(__DIR__ . '/../../Services/Livraison/Blocs/ListeBlModifiable.php');
        $horodatageVerrou = strtotime($verrouilleLe);
        $seulementBlFacultatif = $dateDeploiement !== false
            && $horodatageVerrou !== false
            && $horodatageVerrou < $dateDeploiement
            && count($check['manquantes']) > 0;
        if ($seulementBlFacultatif) {
            foreach ($check['manquantes'] as $m) {
                $trouveBlFacultatif = false;
                foreach ($proto['definition']['etapes'] ?? [] as $etapeDef) {
                    if ((string) ($etapeDef['code'] ?? '') !== (string) ($m['etape'] ?? '')) {
                        continue;
                    }
                    foreach ($etapeDef['actions'] ?? [] as $actDef) {
                        if (
                            (string) ($actDef['code'] ?? '') === (string) ($m['action'] ?? '')
                            && ($actDef['bloc'] ?? '') === 'liste_bl_modifiable'
                            && empty($actDef['obligatoire'])
                        ) {
                            $trouveBlFacultatif = true;
                            break 2;
                        }
                    }
                }
                if (!$trouveBlFacultatif) {
                    $seulementBlFacultatif = false;
                    break;
                }
            }
        }
        if (!$seulementBlFacultatif) {
            Response::error(
                'OBLIGATIONS_MANQUANTES',
                'Des actions obligatoires ne sont pas complètes.',
                409,
                ['manquantes' => $check['manquantes']]
            );
        }
    }

    foreach ($proto['definition']['etapes'] ?? [] as $etape) {
        if (($etape['regle'] ?? null) === 'cloture') {
            $codeCloture = (string) $etape['code'];
            if (!in_array($codeCloture, $etapesValidees, true)) {
                $etapesValidees[] = $codeCloture;
            }
        }
    }

    $auteur = (string) ($session['utilisateur']['nom'] ?? '');
    $reserves = [];
    $bordereau = null;
    $signataire = $livraison['responsable_nom'] !== null ? (string) $livraison['responsable_nom'] : null;
    Repository::enTransaction($pdo, static function () use ($repo, $pdo, $entrepriseId, $id, $verrouilleLe, $etapesValidees, $proto, $reponses, $lien, $auteur, $livraison, $userId, $signataire, &$reserves, &$bordereau): void {
        $repo->verrouiller($id, $verrouilleLe, $etapesValidees);
        // Déchargement reçu avant la livraison (envois dans le désordre) : réapplique les pointages en attente.
        if (UnitesRepository::tablePresente($pdo) && !empty($lien['tournee_id'])) {
            $chargRepo = new ChargementsRepository($pdo, $entrepriseId);
            $retour = $chargRepo->trouverParTournee((string) $lien['tournee_id'], 'retour');
            if ($retour !== null && !empty($retour['reponses'])) {
                $repRetour = json_decode((string) $retour['reponses'], true);
                if (is_array($repRetour) && !empty($repRetour['depot_attente']) && is_array($repRetour['depot_attente'])) {
                    $restantes = (new UnitesRepository($pdo, $entrepriseId))->appliquerDepot($repRetour['depot_attente'], (string) $lien['tournee_id']);
                    $repRetour['depot_attente'] = $restantes;
                    $chargRepo->enregistrerReponses((string) $retour['id'], $repRetour);
                }
            }
        }
        // Bordereau de collecte créé dans la transaction (numéro unique par entreprise).
        $bordereau = (new BordereauService($pdo, $entrepriseId))->creerPourLivraison(
            $id,
            (string) $livraison['arret_id'],
            (string) ($lien['tournee_date'] ?? date('Y-m-d')),
            $proto['definition'],
            $reponses
        );
        // Avant le retour des consignes : les réserves ne dépendent pas de leur table.
        $reserves = ReservesLivraison::creer(
            $pdo, $entrepriseId, $id, (string) $livraison['arret_id'], $userId, $auteur, $signataire, $verrouilleLe, $proto['definition'], $reponses
        );
        if (!ConsignesRepository::tablePresente($pdo)) {
            return;
        }
        foreach ($proto['definition']['etapes'] ?? [] as $etape) {
            foreach ($etape['actions'] ?? [] as $action) {
                $reponse = $reponses[(string) ($etape['code'] ?? '')][(string) ($action['code'] ?? '')] ?? null;
                if (($action['bloc'] ?? '') !== 'compteur_liste' || !is_array($reponse)) {
                    continue;
                }
                // Les supports « sans retour » ne sont jamais dus : aucun mouvement.
                $sansRetour = array_column(array_filter($action['articles'] ?? [], static fn (array $a): bool => !empty($a['sans_retour'])), 'code');
                (new ConsignesRepository($pdo, $entrepriseId))->ecrireLivraison(
                    $id,
                    $lien['lieu_id'] !== null ? (string) $lien['lieu_id'] : null,
                    $lien['tournee_nom'] !== null ? (string) $lien['tournee_nom'] : 'Tournée libre',
                    $auteur !== '' ? $auteur : null,
                    $verrouilleLe,
                    array_diff_key(CompteurListe::lignes($reponse), array_flip($sansRetour)),
                    array_column($action['articles'] ?? [], 'libelle', 'code')
                );
            }
        }
    });
    if ($reserves !== []) {
        // Une seule notification par livraison, avec le nombre s'il y en a plusieurs.
        $premiere = $reserves[0];
        $nombre = count($reserves);
        AlerteBureau::envoyer(
            $pdo,
            $entrepriseId,
            $userId,
            (string) $premiere['id'],
            $nombre > 1 ? $nombre . ' réserves' : 'Réserve · ' . mb_strtolower((string) $premiere['motif']),
            implode(' · ', array_filter([$premiere['lieu_nom'], $premiere['chauffeur_nom']])),
            '/?ecran=signalements',
            'reserve-' . substr(str_replace('-', '', $id), 0, 12),
            static function () use ($pdo, $entrepriseId, $reserves): void {
                $depot = new SignalementsRepository($pdo, $entrepriseId);
                foreach ($reserves as $r) {
                    $depot->ajouterSuivi((string) $r['id'], 'prevenu', null, 'Bureau prévenu');
                }
            }
        );
    }
    if ($bordereau !== null) {
        try {
            (new BordereauService($pdo, $entrepriseId))->tenterEnvoiSiPret($id);
            $bordereau = (new \PrimeLogistics\Repositories\BordereauxRepository($pdo, $entrepriseId))->parLivraison($id) ?? $bordereau;
        } catch (\Throwable) {
            // Un échec d'envoi ne fait jamais échouer le verrouillage.
        }
    }
    Response::success([
        'id' => $id,
        'statut' => 'verrouillee',
        'verrouille_le' => $verrouilleLe,
    ] + ($bordereau !== null ? [
        'bordereau' => [
            'id' => (string) $bordereau['id'],
            'numero' => (string) $bordereau['numero'],
            'email' => $bordereau['email'],
            'envoye_le' => $bordereau['envoye_le'],
        ],
    ] : []));
});

$router->register('livraison.preparation', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonUuidValide): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $chauffeurId = (string) $session['utilisateur']['id'];

    $payload = $request->json();
    $affectationId = $livraisonUuidValide($payload['affectation_id'] ?? null);
    $lieuId = $livraisonUuidValide($payload['lieu_id'] ?? null);
    if ($affectationId === null || $lieuId === null) {
        Response::error('INVALID_INPUT', 'Données invalides.', 400);
    }

    $aujourdhui = (new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d');
    $stAff = $pdo->prepare('SELECT id FROM affectations WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ? AND date = ?');
    $stAff->execute([$entrepriseId, $affectationId, $chauffeurId, $aujourdhui]);
    if ($stAff->fetch() === false) {
        Response::error('AFFECTATION_NOT_FOUND', 'Affectation introuvable.', 404);
    }

    $prepRepo = new PreparationsRepository($pdo, $entrepriseId);
    $prep = $prepRepo->trouverPourAffectationLieuDate($affectationId, $lieuId, $aujourdhui);
    if ($prep === null || (string) ($prep['statut'] ?? '') !== 'prepare') {
        Response::success(['preparation' => null]);
    }

    $lignes = $prepRepo->lignesDe((string) $prep['id']);
    Response::success(['preparation' => [
        'lignes' => array_map(static fn (array $l): array => [
            'produit_id' => $l['produit_id'],
            'code_barres' => $l['code_barres'],
            'libelle' => (string) $l['libelle'],
            'quantite' => (int) $l['quantite'],
        ], $lignes),
        'cagettes' => $prep['cagettes'] !== null ? (int) $prep['cagettes'] : null,
        'prepare_par' => $prep['prepare_par_nom'] !== null ? (string) $prep['prepare_par_nom'] : null,
        'prepare_le' => $prep['prepare_le'] !== null ? (string) $prep['prepare_le'] : null,
    ]]);
});

$router->register('livraison.fiche', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $livraisonUuidValide): void {
    $session = $sessionOuRefusee();
    $role = (string) $session['utilisateur']['role'];
    if ($role === 'preparateur') {
        Response::error('FORBIDDEN', 'Action non autorisée pour votre rôle.', 403);
    }

    $payload = $request->json();
    $arretId = $livraisonUuidValide($payload['arret_id'] ?? null);
    if ($arretId === null) {
        Response::error('INVALID_STOP', 'Arrêt invalide.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $stmt = $pdo->prepare(
        "SELECT a.id AS arret_id, a.tournee_id, a.lieu_id, a.position, a.statut AS arret_statut,
                a.arrivee_reelle, a.fin_sur_place, a.motif_echec, a.note AS arret_note,
                COALESCE(l.nom, a.lieu_nom, 'Point supprimé') AS lieu_nom,
                COALESCE(l.adresse, a.lieu_adresse) AS lieu_adresse,
                l.numero AS lieu_numero,
                COALESCE(l.type, 'magasin') AS lieu_type,
                t.date AS tournee_date, t.affectation_id, t.chauffeur_id, t.tournee_type_id, t.activite,
                " . TourneesRepository::SQL_NOM . " AS tournee_nom,
                u.nom AS chauffeur_nom
         FROM arrets a
         JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
         LEFT JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
         LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
         WHERE a.entreprise_id = ? AND a.id = ?"
    );
    $stmt->execute([$entrepriseId, $arretId]);
    $row = $stmt->fetch(\PDO::FETCH_ASSOC);
    if ($row === false) {
        Response::error('STOP_NOT_FOUND', 'Arrêt introuvable.', 404);
    }

    if ($role === 'chauffeur' && (string) $row['chauffeur_id'] !== (string) $session['utilisateur']['id']) {
        Response::error('FORBIDDEN', 'Accès refusé à cette tournée.', 403);
    }

    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    $photosConservationJ = (int) ($entreprise['photos_conservation_j'] ?? 90);

    $livRepo = new LivraisonsRepository($pdo, $entrepriseId);
    $mediasRepo = new MediasRepository($pdo, $entrepriseId);
    $livRow = $livRepo->trouverParArret($arretId);

    $livraison = null;
    if ($livRow !== null) {
        $proto = $livRepo->trouverProtocoleParId((string) $livRow['protocole_id']);
        $reponses = [];
        foreach ($livRepo->reponsesDe((string) $livRow['id']) as $rep) {
            $reponses[(string) $rep['etape']][(string) $rep['action']] = json_decode((string) $rep['valeur'], true) ?: [];
        }
        $lignes = array_map(static fn (array $l): array => [
            'id' => (string) $l['id'],
            'type' => (string) $l['type'],
            'produit_id' => $l['produit_id'],
            'code_barres' => $l['code_barres'],
            'libelle' => (string) $l['libelle'],
            'qte_initiale' => $l['qte_initiale'] !== null ? (int) $l['qte_initiale'] : null,
            'qte_finale' => (int) $l['qte_finale'],
            'motif' => $l['motif'],
            'motif_court' => Protocoles::motifCourt($l['motif'] !== null ? (string) $l['motif'] : null),
            'note' => $l['note'],
            'source' => (string) $l['source'],
            'position' => (int) $l['position'],
        ], $livRepo->lignesDe((string) $livRow['id']));

        $medias = array_map(static fn (array $m): array => [
            'id' => (string) $m['id'],
            'etape' => (string) $m['etape'],
            'action' => (string) $m['action'],
            'type' => (string) $m['type'],
            'temperature' => $m['temperature'] !== null ? (float) $m['temperature'] : null,
            'pris_le' => (string) $m['pris_le'],
            'recu' => $m['recu_le'] !== null,
        ], $mediasRepo->listerPourLivraison((string) $livRow['id']));

        $livraison = [
            'id' => (string) $livRow['id'],
            'statut' => (string) $livRow['statut'],
            'ouverte_le' => (string) $livRow['ouverte_le'],
            'verrouille_le' => $livRow['verrouille_le'],
            'responsable_nom' => $livRow['responsable_nom'],
            'etape_courante' => (string) $livRow['etape_courante'],
            'etapes_validees' => json_decode((string) $livRow['etapes_validees'], true) ?: [],
            'protocole_version' => (int) $livRow['protocole_version'],
            'definition' => $proto['definition'] ?? null,
            'reponses' => $reponses,
            'lignes' => $lignes,
            'medias' => $medias,
        ];
    }

    $chargRepo = new ChargementsRepository($pdo, $entrepriseId);
    $chargRow = $chargRepo->trouverParTournee((string) $row['tournee_id'], 'depart');
    $chargement = null;
    if ($chargRow !== null) {
        $mediasCharg = array_map(static fn (array $m): array => [
            'id' => (string) $m['id'],
            'etape' => (string) $m['etape'],
            'action' => (string) $m['action'],
            'type' => (string) $m['type'],
            'temperature' => $m['temperature'] !== null ? (float) $m['temperature'] : null,
            'pris_le' => (string) $m['pris_le'],
            'recu' => $m['recu_le'] !== null,
        ], $mediasRepo->listerPourChargement((string) $chargRow['id']));
        $chargement = [
            'id' => (string) $chargRow['id'],
            'debut' => (string) $chargRow['debut'],
            'fin' => $chargRow['fin'],
            'statut' => (string) $chargRow['statut'],
            'cagettes' => $chargRepo->cagettesPourArret((string) $chargRow['id'], $arretId),
            'reponses' => json_decode((string) ($chargRow['reponses'] ?? ''), true) ?: null,
            'definition' => $livRepo->trouverProtocoleParId((string) $chargRow['protocole_id'])['definition'] ?? null,
            'medias' => $mediasCharg,
        ];
    }

    $preparation = null;
    if ($row['lieu_id'] !== null) {
        $stmtPrep = $pdo->prepare(
            "SELECT p.prepare_le, p.cagettes, u.nom AS prepare_par
             FROM preparations p
             LEFT JOIN utilisateurs u ON u.id = p.prepare_par AND u.entreprise_id = p.entreprise_id
             WHERE p.entreprise_id = ? AND p.lieu_id = ? AND p.date = ?
               AND (p.tournee_id = ? OR (? IS NOT NULL AND p.affectation_id = ?))
               AND p.statut = 'prepare'
             ORDER BY p.prepare_le DESC
             LIMIT 1"
        );
        $affId = $row['affectation_id'] !== null ? (string) $row['affectation_id'] : null;
        $stmtPrep->execute([
            $entrepriseId,
            (string) $row['lieu_id'],
            (string) $row['tournee_date'],
            (string) $row['tournee_id'],
            $affId,
            $affId,
        ]);
        $prepRow = $stmtPrep->fetch(\PDO::FETCH_ASSOC);
        if ($prepRow !== false) {
            $preparation = [
                'prepare_par' => $prepRow['prepare_par'] !== null ? (string) $prepRow['prepare_par'] : null,
                'prepare_le' => $prepRow['prepare_le'] !== null ? (string) $prepRow['prepare_le'] : null,
                'cagettes' => $prepRow['cagettes'] !== null ? (int) $prepRow['cagettes'] : null,
            ];
        }
    }

    $unites = !UnitesRepository::tablePresente($pdo) ? [] : array_map(static fn (array $u): array => [
        'id' => (string) $u['id'],
        'zone' => $u['zone'] ?? null,
        'surveille' => !empty($u['surveille']),
        'scelle_depart' => $u['scelle_depart'] ?? null,
        'scelle_arrivee' => $u['scelle_arrivee'] ?? null,
        'code' => (string) $u['code'],
        'libelle' => $u['libelle'],
        'poids_g' => $u['poids_g'] !== null ? (int) $u['poids_g'] : null,
        'statut' => (string) $u['statut'],
        'motif' => $u['motif'],
        'note' => $u['note'],
    ], (new UnitesRepository($pdo, $entrepriseId))->deArret($arretId));

    // V1.7.0.3 — Signalements montrés sur la fiche.
    $signalements = [];
    if (SignalementsRepository::tablePresente($pdo)) {
        $codes = array_column($unites, 'code');
        // La fiche suit l'activité de sa tournée : réserves ou signalements.
        $famille = !empty(ConfigurationLivraison::definitionPour($pdo, $entrepriseId, $row['activite'] !== null ? (string) $row['activite'] : null)['modules']['reserves']);
        foreach (SignalementsRepository::pourTournee($pdo, $entrepriseId, $famille)->pourFiche($arretId, (string) $row['tournee_id']) as $s) {
            $vue = SignalementsRepository::vue($s);
            if ($vue['moment'] !== 'chargement' || array_intersect($vue['bacs'], $codes) !== []) {
                $signalements[] = $vue;
            }
        }
    }

    // Soldes du client juste après cette livraison (jamais ceux d'une livraison postérieure).
    $soldesConsignes = null;
    if ($livRow !== null && $livRow['verrouille_le'] !== null && $row['lieu_id'] !== null && ConsignesRepository::tablePresente($pdo)) {
        $soldesConsignes = (object) (new ConsignesRepository($pdo, $entrepriseId))->soldesAu((string) $row['lieu_id'], (string) $livRow['verrouille_le']);
    }

    Response::success([
        'consignes_soldes' => $soldesConsignes,
        'signalements' => $signalements,
        'unites' => $unites,
        'photos_conservation_j' => $photosConservationJ,
        'point' => [
            'id' => $row['lieu_id'],
            'numero' => $row['lieu_numero'],
            'nom' => (string) $row['lieu_nom'],
            'adresse' => $row['lieu_adresse'],
            'type' => (string) $row['lieu_type'],
        ],
        'tournee' => [
            // Les libellés d'une fiche suivent l'activité de sa tournée, jamais l'activité actuelle.
            'activite_def' => $row['activite'] !== null ? ConfigurationLivraison::definitionPour($pdo, $entrepriseId, (string) $row['activite']) : null,
            'id' => (string) $row['tournee_id'],
            'nom' => $row['tournee_nom'] ?? 'Tournée libre',
            'date' => (string) $row['tournee_date'],
            'chauffeur_id' => $row['chauffeur_id'],
            'chauffeur_nom' => $row['chauffeur_nom'],
        ],
        'arret' => [
            'id' => (string) $row['arret_id'],
            'position' => (int) $row['position'],
            'arrivee_reelle' => $row['arrivee_reelle'],
            'fin_sur_place' => $row['fin_sur_place'],
            'statut' => (string) $row['arret_statut'],
            'motif_echec' => $row['motif_echec'],
            'note' => $row['arret_note'],
        ],
        'livraison' => $livraison,
        'bordereau' => $livraison !== null && \PrimeLogistics\Repositories\BordereauxRepository::tablePresente($pdo)
            ? (new \PrimeLogistics\Repositories\BordereauxRepository($pdo, $entrepriseId))->parLivraison((string) $livraison['id'])
            : null,
        'chargement' => $chargement,
        'preparation' => $preparation,
    ]);
});
