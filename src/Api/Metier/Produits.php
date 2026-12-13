<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\ProduitsRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Services\ScheduleFileService;
use PrimeLogistics\Support\FileCache;

/**
 * V1.4 — API métier : catalogue de produits et imports Excel/CSV.
 */

$formaterProduit = static fn (array $p): array => [
    'id' => (string) $p['id'],
    'code_barres' => (string) $p['code_barres'],
    'libelle' => (string) $p['libelle'],
    'categorie' => $p['categorie'] !== null ? (string) $p['categorie'] : null,
    'actif' => (bool) $p['actif'],
    'cree_par_scan' => !empty($p['cree_par_scan']),
    'maj_le' => (string) $p['maj_le'],
];

$cacheImportProduits = static fn (): FileCache => new FileCache(dirname(__DIR__, 3) . '/storage/cache/produits-import');

$router->register('produits.catalogue', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $formaterProduit): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $depuis = null;
    if (is_string($payload['depuis'] ?? null) && trim((string) $payload['depuis']) !== '') {
        try {
            $tz = new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'));
            $depuis = (new \DateTimeImmutable(trim((string) $payload['depuis'])))->setTimezone($tz)->format('Y-m-d H:i:s');
        } catch (\Throwable) {
            $depuis = null;
        }
    }

    $pdo = $pdoDeSession($session);
    $repo = new ProduitsRepository($pdo, (string) $session['entreprise_id']);
    $liste = array_map($formaterProduit, $repo->catalogue($depuis));

    $tz = new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'));
    $serveurLe = (new \DateTimeImmutable('now', $tz))->format('Y-m-d\TH:i:s');

    Response::success([
        'produits' => $liste,
        'serveur_le' => $serveurLe,
    ]);
});

$router->register('produits.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $formaterProduit): void {
    $session = $sessionOuRefusee();
    $role = (string) $session['utilisateur']['role'];
    $payload = $request->json();

    $idFourni = is_string($payload['id'] ?? null) ? strtolower(trim((string) $payload['id'])) : '';
    $codeBarres = is_string($payload['code_barres'] ?? null) ? preg_replace('/\s+/', '', trim((string) $payload['code_barres'])) : '';
    $libelle = is_string($payload['libelle'] ?? null) ? trim((string) $payload['libelle']) : '';
    $categorieRaw = is_string($payload['categorie'] ?? null) ? trim((string) $payload['categorie']) : '';
    $categorie = $categorieRaw !== '' ? mb_substr($categorieRaw, 0, 60) : null;

    if (!is_string($codeBarres) || preg_match('/^[0-9A-Za-z-]{6,32}$/', $codeBarres) !== 1) {
        Response::error('INVALID_BARCODE', 'Le code-barres doit faire 6 à 32 caractères alphanumériques.', 400);
    }
    $lenLib = mb_strlen($libelle, 'UTF-8');
    if ($lenLib < 1 || $lenLib > 160) {
        Response::error('INVALID_LABEL', 'Le libellé doit faire entre 1 et 160 caractères.', 400);
    }

    $pdo = $pdoDeSession($session);
    $repo = new ProduitsRepository($pdo, (string) $session['entreprise_id']);

    $existantParId = $idFourni !== '' ? $repo->trouverParId($idFourni) : null;
    if ($role === 'chauffeur' && $existantParId !== null) {
        Response::error('FORBIDDEN', 'Un chauffeur ne peut pas modifier un produit existant.', 403);
    }

    $existantParCode = $repo->trouverParCode($codeBarres);
    if ($existantParCode !== null && ($existantParId === null || (string) $existantParCode['id'] !== (string) $existantParId['id'])) {
        Response::error(
            'CODE_EXISTANT',
            'Ce code-barres existe déjà : ' . $existantParCode['libelle'] . '.',
            409,
            ['produit' => $formaterProduit($existantParCode)]
        );
    }

    if ($existantParId !== null) {
        $repo->modifier((string) $existantParId['id'], $codeBarres, $libelle, $categorie);
        $sauve = $repo->trouverParId((string) $existantParId['id']);
    } else {
        $nouvelId = preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $idFourni) === 1
            ? $idFourni
            : Repository::uuid();
        $repo->creer($nouvelId, $codeBarres, $libelle, $categorie, $role === 'chauffeur');
        $sauve = $repo->trouverParId($nouvelId);
    }

    Response::success(['produit' => $sauve ? $formaterProduit($sauve) : null]);
});

$router->register('produits.desactiver', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
    if ($id === '') {
        Response::error('INVALID_PRODUCT', 'Produit invalide.', 400);
    }
    $pdo = $pdoDeSession($session);
    $repo = new ProduitsRepository($pdo, (string) $session['entreprise_id']);
    if ($repo->trouverParId($id) === null) {
        Response::error('PRODUCT_NOT_FOUND', 'Produit introuvable.', 404);
    }
    $repo->desactiver($id);
    Response::success(['id' => $id, 'actif' => false]);
});

$router->register('produits.modele', static function (Request $request) use ($sessionOuRefusee): void {
    $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $csv = "\xEF\xBB\xBF" . "code_barres;libelle;categorie\r\n" . "3760123450018;Salade César poulet 250 g;Salades\r\n";
    header('Content-Type: text/csv; charset=UTF-8');
    header('Content-Length: ' . strlen($csv));
    header('Content-Disposition: attachment; filename="modele-catalogue.csv"');
    echo $csv;
    exit;
});

$router->register('produits.import.analyser', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $cacheImportProduits): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $fichier = $_FILES['fichier'] ?? null;
    if (!is_array($fichier) || ($fichier['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        Response::error('INVALID_FILE', 'Choisissez un fichier Excel ou CSV.', 400);
    }
    $nom = basename((string) ($fichier['name'] ?? 'catalogue.csv'));
    $ext = mb_strtolower(pathinfo($nom, PATHINFO_EXTENSION));
    if (!in_array($ext, ['xlsx', 'csv'], true)) {
        Response::error('INVALID_FILE', 'Format accepté : .xlsx ou .csv.', 400);
    }
    $tmp = (string) ($fichier['tmp_name'] ?? '');
    if ($tmp === '' || !is_file($tmp)) {
        Response::error('INVALID_FILE', 'Fichier illisible.', 400);
    }
    $bytes = file_get_contents($tmp);
    if ($bytes === false || $bytes === '') {
        Response::error('INVALID_FILE', 'Fichier vide.', 400);
    }
    $maxBytes = 5 * 1024 * 1024;
    if (strlen($bytes) > $maxBytes) {
        Response::error('FILE_TOO_LARGE', 'Le fichier dépasse 5 Mo.', 413);
    }

    $service = new ScheduleFileService();
    try {
        $table = $service->parseTable($nom, $bytes, $maxBytes);
    } catch (\RuntimeException $err) {
        Response::error('EXCEL_UNAVAILABLE', $err->getMessage(), 422);
    } catch (\InvalidArgumentException $err) {
        Response::error('INVALID_IMPORT', $err->getMessage(), 400);
    }

    $normaliserEntete = static fn (string $s): string => strtr(
        mb_strtolower(trim($s, " \t\"")),
        ['é' => 'e', 'è' => 'e', 'ê' => 'e', 'à' => 'a', 'ç' => 'c', 'ù' => 'u']
    );

    $idxCode = null;
    $idxLib = null;
    $idxCat = null;
    $headerRow = -1;
    foreach ($table as $i => $row) {
        foreach ($row as $colIdx => $cell) {
            $h = $normaliserEntete((string) $cell);
            if ($idxCode === null && in_array($h, ['code_barres', 'code', 'ean', 'code-barres'], true)) {
                $idxCode = $colIdx;
            }
            if ($idxLib === null && in_array($h, ['libelle', 'produit', 'designation'], true)) {
                $idxLib = $colIdx;
            }
            if ($idxCat === null && in_array($h, ['categorie'], true)) {
                $idxCat = $colIdx;
            }
        }
        if ($idxCode !== null && $idxLib !== null) {
            $headerRow = $i;
            break;
        }
        $idxCode = null;
        $idxLib = null;
        $idxCat = null;
    }

    if ($headerRow < 0) {
        Response::error('INVALID_IMPORT', 'Colonnes attendues : code_barres et libelle.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $existants = (new ProduitsRepository($pdo, $entrepriseId))->indexParCode();

    $nouveaux = [];
    $maj = [];
    $erreurs = [];
    $codesFichier = [];

    foreach (array_slice($table, $headerRow + 1) as $offset => $row) {
        $numLigne = $headerRow + 2 + $offset;
        $rawCode = (string) ($row[$idxCode] ?? '');
        $rawLib = (string) ($row[$idxLib] ?? '');
        $rawCat = $idxCat !== null ? (string) ($row[$idxCat] ?? '') : '';

        if (trim($rawCode) === '' && trim($rawLib) === '' && trim($rawCat) === '') {
            continue;
        }

        $code = preg_replace('/\s+/', '', trim($rawCode));
        $lib = trim($rawLib);
        $cat = trim($rawCat);
        $cat = $cat !== '' ? mb_substr($cat, 0, 60) : null;

        if ($code === '') {
            $erreurs[] = ['ligne' => $numLigne, 'message' => 'Code-barres manquant'];
            continue;
        }
        if (!is_string($code) || preg_match('/^[0-9A-Za-z-]{6,32}$/', $code) !== 1) {
            $erreurs[] = ['ligne' => $numLigne, 'message' => 'Code-barres invalide'];
            continue;
        }
        if ($lib === '') {
            $erreurs[] = ['ligne' => $numLigne, 'message' => 'Libellé manquant'];
            continue;
        }
        $lib = mb_substr($lib, 0, 160);
        if (isset($codesFichier[$code])) {
            $erreurs[] = ['ligne' => $numLigne, 'message' => 'Code-barres en double dans le fichier'];
            continue;
        }
        $codesFichier[$code] = true;

        if (isset($existants[$code])) {
            $ex = $existants[$code];
            if ($ex['libelle'] !== $lib || $ex['categorie'] !== $cat || $ex['actif'] !== 1) {
                $maj[] = ['id' => $ex['id'], 'libelle' => $lib, 'categorie' => $cat];
            }
        } else {
            $nouveaux[] = ['code_barres' => $code, 'libelle' => $lib, 'categorie' => $cat];
        }
    }

    $jeton = bin2hex(random_bytes(16));
    $cacheImportProduits()->set($entrepriseId . ':' . $jeton, [
        'fichier' => $nom,
        'nouveaux' => $nouveaux,
        'maj' => $maj,
        'erreurs' => $erreurs,
    ], 900);

    Response::success([
        'jeton' => $jeton,
        'fichier' => $nom,
        'nouveaux' => count($nouveaux),
        'mis_a_jour' => count($maj),
        'erreurs' => $erreurs,
    ]);
});

$router->register('produits.import.valider', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $cacheImportProduits): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $payload = $request->json();
    $jeton = is_string($payload['jeton'] ?? null) ? trim((string) $payload['jeton']) : '';
    if (preg_match('/^[0-9a-f]{32}$/', $jeton) !== 1) {
        Response::error('INVALID_TOKEN', 'Analyse expirée ou invalide.', 400);
    }

    $entrepriseId = (string) $session['entreprise_id'];
    $cle = $entrepriseId . ':' . $jeton;
    $cache = $cacheImportProduits();
    $analyse = $cache->get($cle);
    if (!is_array($analyse)) {
        Response::error('IMPORT_EXPIRED', 'L’analyse a expiré, importez de nouveau le fichier.', 404);
    }

    $pdo = $pdoDeSession($session);
    $repo = new ProduitsRepository($pdo, $entrepriseId);
    $repo->appliquerImport(
        (string) ($analyse['fichier'] ?? 'catalogue.csv'),
        is_array($analyse['nouveaux'] ?? null) ? $analyse['nouveaux'] : [],
        is_array($analyse['maj'] ?? null) ? $analyse['maj'] : [],
        is_array($analyse['erreurs'] ?? null) ? $analyse['erreurs'] : [],
        (string) ($session['utilisateur']['id'] ?? '') ?: null
    );
    $cache->set($cle, null, 0);

    Response::success([
        'nouveaux' => count($analyse['nouveaux'] ?? []),
        'mis_a_jour' => count($analyse['maj'] ?? []),
        'erreurs' => count($analyse['erreurs'] ?? []),
    ]);
});

$router->register('produits.dernier_import', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'preparateur']);
    $pdo = $pdoDeSession($session);
    $dernier = (new ProduitsRepository($pdo, (string) $session['entreprise_id']))->dernierImport();
    Response::success(['import' => $dernier]);
});
