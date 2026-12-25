<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\DeroulesRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Services\Livraison\Activites;
use PrimeLogistics\Services\Livraison\Definitions\Personnalise;
use PrimeLogistics\Services\Livraison\DerouleService;
use PrimeLogistics\Services\Livraison\Protocoles;

/**
 * V1.7.0.6 — Routes de l'éditeur de déroulé « Personnalisé ».
 * Toutes réservées à l'administrateur avec la fonction de forfait « preuves ».
 */
$derouleExigerAdminPreuves = static function () use ($sessionOuRefusee): array {
    $session = $sessionOuRefusee(['admin']);
    $forfait = (string) ($session['forfaitLigne']['forfait'] ?? 'interne');
    if (!CatalogueForfaits::aFonction($forfait, 'preuves')) {
        Response::error('FORFAIT_INSUFFISANT', 'Votre forfait ne permet pas de personnaliser le déroulé.', 403);
    }

    return $session;
};

$router->register('deroule.lire', static function (Request $request) use ($derouleExigerAdminPreuves, $pdoDeSession): void {
    $session = $derouleExigerAdminPreuves();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $repo = new DeroulesRepository($pdo, $entrepriseId);
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();

    $brouillon = $repo->lireBrouillon();
    $versions = $repo->listeVersions();
    $derniere = $repo->derniereVersion();

    Response::success([
        'brouillon' => $brouillon['contenu'] ?? null,
        'revision' => $brouillon['revision'] ?? null,
        'base_version' => $brouillon['base_version'] ?? null,
        'maj_le' => $brouillon['maj_le'] ?? null,
        'maj_par_nom' => $brouillon['maj_par_nom'] ?? null,
        'versions' => $versions,
        'version_utilisee' => $derniere !== null ? [
            'numero' => $derniere['numero'],
            'note' => $derniere['note'],
            'publie_le' => $derniere['publie_le'],
            'publie_par_nom' => $derniere['publie_par_nom'],
        ] : null,
        'contenu_publie' => $derniere['contenu'] ?? null,
        'activite_courante' => $entreprise['activite'] ?? null,
    ]);
});

$router->register('deroule.creer', static function (Request $request) use ($derouleExigerAdminPreuves, $pdoDeSession): void {
    $session = $derouleExigerAdminPreuves();
    $payload = $request->json();
    $modele = is_string($payload['modele'] ?? null) ? trim($payload['modele']) : 'zero';
    $remplacer = !empty($payload['remplacer']);

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) ($session['utilisateur']['id'] ?? '');
    $repo = new DeroulesRepository($pdo, $entrepriseId);

    $existant = $repo->lireBrouillon();
    if ($existant !== null && !$remplacer) {
        Response::error('BROUILLON_EXISTANT', 'Un brouillon existe déjà.', 409);
    }
    $revisionAttendue = $payload['revision'] ?? null;
    if ($existant !== null && $remplacer && (!is_int($revisionAttendue) || $existant['revision'] !== $revisionAttendue)) {
        Response::error('BROUILLON_MODIFIE', 'Ce brouillon a été modifié entre-temps.', 409, [
            'brouillon' => $existant['contenu'],
            'revision' => $existant['revision'],
            'base_version' => $existant['base_version'],
            'maj_le' => $existant['maj_le'],
            'maj_par_nom' => $existant['maj_par_nom'],
        ]);
    }

    try {
        $contenu = DerouleService::depuisModele($modele);
        $contenu = DerouleService::nettoyerContenu($contenu);
    } catch (\InvalidArgumentException $e) {
        Response::error('INVALID_TEMPLATE', $e->getMessage(), 400);
    }

    $derniere = $repo->derniereVersion();
    $sauve = $repo->creerOuRemplacerBrouillon($contenu, $derniere['numero'] ?? null, $userId !== '' ? $userId : null);

    Response::success([
        'brouillon' => $sauve['contenu'],
        'revision' => $sauve['revision'],
        'base_version' => $sauve['base_version'],
        'maj_le' => $sauve['maj_le'],
        'maj_par_nom' => $sauve['maj_par_nom'],
    ]);
});

$router->register('deroule.enregistrer', static function (Request $request) use ($derouleExigerAdminPreuves, $pdoDeSession): void {
    $session = $derouleExigerAdminPreuves();
    $payload = $request->json();
    $revision = $payload['revision'] ?? null;
    if (!is_int($revision) || $revision < 1) {
        Response::error('INVALID_REVISION', 'Révision manquante ou invalide.', 400);
    }

    try {
        $contenu = DerouleService::nettoyerContenu($payload['contenu'] ?? null);
    } catch (\InvalidArgumentException $e) {
        Response::error('INVALID_DRAFT', $e->getMessage(), 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) ($session['utilisateur']['id'] ?? '');
    $repo = new DeroulesRepository($pdo, $entrepriseId);

    $ok = $repo->mettreAJourBrouillon($contenu, $revision, $userId !== '' ? $userId : null);
    if (!$ok) {
        $actuel = $repo->lireBrouillon();
        if ($actuel === null) {
            Response::error('DRAFT_NOT_FOUND', 'Aucun brouillon à enregistrer.', 404);
        }
        Response::error('BROUILLON_MODIFIE', 'Ce brouillon a été modifié entre-temps.', 409, [
            'brouillon' => $actuel['contenu'],
            'revision' => $actuel['revision'],
            'base_version' => $actuel['base_version'],
            'maj_le' => $actuel['maj_le'],
            'maj_par_nom' => $actuel['maj_par_nom'],
        ]);
    }

    $maj = $repo->lireBrouillon();
    Response::success([
        'brouillon' => $maj['contenu'],
        'revision' => $maj['revision'],
        'base_version' => $maj['base_version'],
        'maj_le' => $maj['maj_le'],
        'maj_par_nom' => $maj['maj_par_nom'],
    ]);
});

$router->register('deroule.publier', static function (Request $request) use ($derouleExigerAdminPreuves, $pdoDeSession): void {
    $session = $derouleExigerAdminPreuves();
    $payload = $request->json();
    $revision = $payload['revision'] ?? null;
    if (!is_int($revision) || $revision < 1) {
        Response::error('INVALID_REVISION', 'Révision manquante ou invalide.', 400);
    }
    $note = is_string($payload['note'] ?? null)
        ? mb_substr(trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $payload['note'])), 0, 120, 'UTF-8')
        : null;
    if ($note === '') {
        $note = null;
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) ($session['utilisateur']['id'] ?? '');
    $userNom = mb_substr(trim((string) ($session['utilisateur']['nom'] ?? '')), 0, 120, 'UTF-8');

    $resultat = null;
    $erreurHttp = null;

    Repository::enTransaction($pdo, static function () use (
        $pdo,
        $entrepriseId,
        $userId,
        $userNom,
        $revision,
        $note,
        &$resultat,
        &$erreurHttp
    ): void {
        $livRepo = new LivraisonsRepository($pdo, $entrepriseId);
        $derRepo = new DeroulesRepository($pdo, $entrepriseId);
        $livRepo->verrouillerEntreprise();

        $brouillon = $derRepo->lireBrouillon(true);
        if ($brouillon === null) {
            $erreurHttp = ['code' => 'DRAFT_NOT_FOUND', 'message' => 'Aucun brouillon à publier.', 'status' => 404, 'details' => []];

            return;
        }
        if ($brouillon['revision'] !== $revision) {
            $erreurHttp = [
                'code' => 'BROUILLON_MODIFIE',
                'message' => 'Ce brouillon a été modifié entre-temps.',
                'status' => 409,
                'details' => [
                    'brouillon' => $brouillon['contenu'],
                    'revision' => $brouillon['revision'],
                    'base_version' => $brouillon['base_version'],
                    'maj_le' => $brouillon['maj_le'],
                    'maj_par_nom' => $brouillon['maj_par_nom'],
                ],
            ];

            return;
        }

        try {
            $contenu = DerouleService::nettoyerContenu($brouillon['contenu']);
        } catch (\InvalidArgumentException $e) {
            $erreurHttp = ['code' => 'INVALID_DRAFT', 'message' => $e->getMessage(), 'status' => 422, 'details' => []];

            return;
        }

        $erreurs = DerouleService::verifier($contenu);
        if ($erreurs !== []) {
            $erreurHttp = [
                'code' => 'DEROULE_INVALIDE',
                'message' => 'Corrigez les points signalés avant de publier.',
                'status' => 422,
                'details' => ['erreurs' => $erreurs],
            ];

            return;
        }

        $derniere = $derRepo->derniereVersion(true);
        if ($derniere !== null && Protocoles::empreinte($contenu) === Protocoles::empreinte($derniere['contenu'])) {
            $erreurHttp = ['code' => 'RIEN_A_PUBLIER', 'message' => 'Rien à publier.', 'status' => 409, 'details' => []];

            return;
        }

        try {
            $defMagasin = Personnalise::compiler($contenu, 'magasin');
            $defBoutique = Personnalise::compiler($contenu, 'boutique');
        } catch (\InvalidArgumentException $e) {
            $erreurHttp = ['code' => 'COMPILATION_ERROR', 'message' => $e->getMessage(), 'status' => 422, 'details' => []];

            return;
        }

        $numero = ($derniere['numero'] ?? 0) + 1;
        $derRepo->insererVersion($numero, $contenu, $note, $userId !== '' ? $userId : null, $userNom !== '' ? $userNom : null);

        // Les deux protocoles reçoivent toujours le même numéro de version.
        $livRepo->creerNouvelleVersion(Personnalise::CODE_MAGASIN, $numero, $defMagasin, true);
        $livRepo->creerNouvelleVersion(Personnalise::CODE_BOUTIQUE, $numero, $defBoutique, true);

        $mots = Personnalise::normaliserMots($contenu['mots']);
        $motifsJson = json_encode(Personnalise::motifsEchecDepuisContenu($contenu), JSON_UNESCAPED_UNICODE);

        $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
        $activiteCourante = (string) ($entreprise['activite'] ?? '');
        if ($activiteCourante === Personnalise::CODE_ACTIVITE) {
            $pdo->prepare('UPDATE entreprises SET duree_magasin_min = ?, duree_boutique_min = ? WHERE id = ?')
                ->execute([$mots['magasin']['duree'], $mots['boutique']['duree'], $entrepriseId]);
            $pdo->prepare(
                'INSERT INTO activites_reglages (entreprise_id, activite, duree_magasin_min, duree_boutique_min, motifs_echec)
                 VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   duree_magasin_min = VALUES(duree_magasin_min),
                   duree_boutique_min = VALUES(duree_boutique_min),
                   motifs_echec = VALUES(motifs_echec)'
            )->execute([$entrepriseId, Personnalise::CODE_ACTIVITE, $mots['magasin']['duree'], $mots['boutique']['duree'], $motifsJson]);
        } else {
            $pdo->prepare(
                'INSERT INTO activites_reglages (entreprise_id, activite, duree_magasin_min, duree_boutique_min, motifs_echec)
                 VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   duree_magasin_min = VALUES(duree_magasin_min),
                   duree_boutique_min = VALUES(duree_boutique_min),
                   motifs_echec = VALUES(motifs_echec)'
            )->execute([$entrepriseId, Personnalise::CODE_ACTIVITE, $mots['magasin']['duree'], $mots['boutique']['duree'], $motifsJson]);
        }

        $derRepo->majBaseVersionBrouillon($numero, $userId !== '' ? $userId : null);
        $maj = $derRepo->lireBrouillon();
        Activites::viderCache();

        $resultat = [
            'numero' => $numero,
            'revision' => $maj['revision'] ?? ($revision + 1),
            'base_version' => $numero,
            'versions' => $derRepo->listeVersions(),
            'contenu_publie' => $contenu,
            'activite_courante' => $activiteCourante !== '' ? $activiteCourante : null,
            'deja_active' => $activiteCourante === Personnalise::CODE_ACTIVITE,
        ];
    });

    if ($erreurHttp !== null) {
        Response::error($erreurHttp['code'], $erreurHttp['message'], $erreurHttp['status'], $erreurHttp['details']);
    }

    Response::success($resultat ?? []);
});

$router->register('deroule.reprendre', static function (Request $request) use ($derouleExigerAdminPreuves, $pdoDeSession): void {
    $session = $derouleExigerAdminPreuves();
    $payload = $request->json();
    $numero = $payload['numero'] ?? null;
    if (!is_int($numero) || $numero < 1) {
        Response::error('INVALID_VERSION', 'Numéro de version invalide.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) ($session['utilisateur']['id'] ?? '');
    $repo = new DeroulesRepository($pdo, $entrepriseId);

    $version = $repo->trouverVersion($numero);
    if ($version === null) {
        Response::error('VERSION_NOT_FOUND', 'Version introuvable.', 404);
    }
    $existant = $repo->lireBrouillon();
    $revisionAttendue = $payload['revision'] ?? null;
    if ($existant !== null && is_int($revisionAttendue) && $existant['revision'] !== $revisionAttendue) {
        Response::error('BROUILLON_MODIFIE', 'Ce brouillon a été modifié entre-temps.', 409, [
            'brouillon' => $existant['contenu'],
            'revision' => $existant['revision'],
            'base_version' => $existant['base_version'],
            'maj_le' => $existant['maj_le'],
            'maj_par_nom' => $existant['maj_par_nom'],
        ]);
    }

    $sauve = $repo->creerOuRemplacerBrouillon($version['contenu'], $numero, $userId !== '' ? $userId : null);

    Response::success([
        'brouillon' => $sauve['contenu'],
        'revision' => $sauve['revision'],
        'base_version' => $sauve['base_version'],
        'maj_le' => $sauve['maj_le'],
        'maj_par_nom' => $sauve['maj_par_nom'],
    ]);
});

$router->register('deroule.version', static function (Request $request) use ($derouleExigerAdminPreuves, $pdoDeSession): void {
    $session = $derouleExigerAdminPreuves();
    $payload = $request->json();
    $brut = $payload['numero'] ?? $request->query('numero');
    $numero = is_numeric($brut) ? (int) $brut : 0;
    if ($numero < 1) {
        Response::error('INVALID_VERSION', 'Numéro de version invalide.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $version = (new DeroulesRepository($pdo, $entrepriseId))->trouverVersion($numero);
    if ($version === null) {
        Response::error('VERSION_NOT_FOUND', 'Version introuvable.', 404);
    }

    Response::success(['version' => $version]);
});
