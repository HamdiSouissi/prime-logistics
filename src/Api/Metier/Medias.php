<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\MediasRepository;
use PrimeLogistics\Services\Livraison\MiniatureMedia;

/**
 * V1.4 — API métier : téléversement et lecture sécurisée des photos et signatures.
 */

$mediaRacine = static fn (): string => dirname(__DIR__, 3) . '/storage/medias';

$router->register('medias.upload', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $mediaRacine): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $rawId = $_POST['id'] ?? '';
    $id = is_string($rawId) ? strtolower(trim($rawId)) : '';
    if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id) !== 1) {
        Response::error('INVALID_MEDIA', 'Identifiant de média invalide.', 400);
    }

    $fichier = $_FILES['fichier'] ?? null;
    if (!is_array($fichier) || ($fichier['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        Response::error('INVALID_FILE', 'Fichier manquant ou illisible.', 400);
    }

    $tmpPath = (string) ($fichier['tmp_name'] ?? '');
    if ($tmpPath === '' || !is_file($tmpPath)) {
        Response::error('INVALID_FILE', 'Fichier temporaire introuvable.', 400);
    }
    $taille = (int) filesize($tmpPath);
    if ($taille <= 0 || $taille > 2 * 1024 * 1024) {
        Response::error('FILE_TOO_LARGE', 'Le fichier doit faire au maximum 2 Mo.', 413);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) $session['utilisateur']['id'];

    $repo = new MediasRepository($pdo, $entrepriseId);
    $media = $repo->trouverParId($id);
    if ($media === null) {
        Response::error('MEDIA_NOT_FOUND', 'Média non déclaré.', 404);
    }

    $autorise = false;
    if ($media['livraison_id'] !== null) {
        $stmt = $pdo->prepare(
            'SELECT t.chauffeur_id
             FROM livraisons lv
             JOIN arrets a ON a.id = lv.arret_id AND a.entreprise_id = lv.entreprise_id
             JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
             WHERE lv.entreprise_id = ? AND lv.id = ?'
        );
        $stmt->execute([$entrepriseId, $media['livraison_id']]);
        $autorise = ((string) ($stmt->fetchColumn() ?: '')) === $userId;
    } elseif ($media['chargement_id'] !== null) {
        $stmt = $pdo->prepare(
            'SELECT t.chauffeur_id
             FROM chargements c
             JOIN tournees t ON t.id = c.tournee_id AND t.entreprise_id = c.entreprise_id
             WHERE c.entreprise_id = ? AND c.id = ?'
        );
        $stmt->execute([$entrepriseId, $media['chargement_id']]);
        $autorise = ((string) ($stmt->fetchColumn() ?: '')) === $userId;
    }
    if (!$autorise) {
        Response::error('FORBIDDEN', 'Accès refusé à ce média.', 403);
    }

    if ($media['recu_le'] !== null && $media['chemin'] !== null) {
        Response::success(['id' => $id, 'recu' => true]);
    }

    $finfo = new \finfo(FILEINFO_MIME_TYPE);
    $mime = (string) $finfo->file($tmpPath);
    $attendu = ($media['type'] ?? 'photo') === 'signature' ? 'image/png' : 'image/jpeg';
    if ($mime !== $attendu) {
        Response::error('INVALID_MIME', 'Format d’image non autorisé.', 400);
    }

    $ext = $mime === 'image/png' ? 'png' : 'jpg';
    $mois = substr((string) ($media['pris_le'] ?? date('Y-m-d')), 0, 7);
    if (preg_match('/^\d{4}-\d{2}$/', $mois) !== 1) {
        $mois = date('Y-m');
    }

    $relatif = $entrepriseId . '/' . $mois . '/' . $id . '.' . $ext;
    $dossier = $mediaRacine() . '/' . $entrepriseId . '/' . $mois;
    if (!is_dir($dossier) && !mkdir($dossier, 0750, true) && !is_dir($dossier)) {
        Response::error('STORAGE_ERROR', 'Impossible de créer le dossier de stockage.', 500);
    }

    $dest = $mediaRacine() . '/' . $relatif;
    if (!move_uploaded_file($tmpPath, $dest)) {
        if (!rename($tmpPath, $dest)) {
            Response::error('STORAGE_ERROR', 'Impossible d’enregistrer le fichier.', 500);
        }
    }
    @chmod($dest, 0640);
    // Perf : miniature 360 px créée à l'envoi (un échec n'empêche jamais l'enregistrement de l'original).
    try {
        MiniatureMedia::assurer($dest);
    } catch (\Throwable) {
        // l'original reste servi tel quel
    }

    $repo->marquerRecu($id, $relatif, $taille);
    if (!empty($media['livraison_id'])) {
        try {
            (new \PrimeLogistics\Services\Livraison\BordereauService($pdo, $entrepriseId))
                ->tenterEnvoiSiPret((string) $media['livraison_id']);
        } catch (\Throwable) {
            // Un échec d'envoi de bordereau ne fait jamais échouer la réception d'un média.
        }
    }
    Response::success(['id' => $id, 'recu' => true, 'octets' => $taille]);
});

$router->register('medias.get', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $mediaRacine): void {
    $session = $sessionOuRefusee();
    $role = (string) $session['utilisateur']['role'];
    if ($role === 'preparateur') {
        Response::error('FORBIDDEN', 'Action non autorisée pour votre rôle.', 403);
    }

    $rawId = $request->query('id');
    $id = is_string($rawId) ? strtolower(trim($rawId)) : '';
    if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id) !== 1) {
        Response::error('INVALID_MEDIA', 'Identifiant invalide.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $media = (new MediasRepository($pdo, $entrepriseId))->trouverParId($id);
    if ($media === null || $media['chemin'] === null) {
        Response::error('MEDIA_NOT_FOUND', 'Média introuvable.', 404);
    }

    if ($role === 'chauffeur') {
        $userId = (string) $session['utilisateur']['id'];
        $proprietaire = '';
        if ($media['livraison_id'] !== null) {
            $stmt = $pdo->prepare(
                'SELECT t.chauffeur_id
                 FROM livraisons lv
                 JOIN arrets a ON a.id = lv.arret_id AND a.entreprise_id = lv.entreprise_id
                 JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
                 WHERE lv.entreprise_id = ? AND lv.id = ?'
            );
            $stmt->execute([$entrepriseId, $media['livraison_id']]);
            $proprietaire = (string) ($stmt->fetchColumn() ?: '');
        } elseif ($media['chargement_id'] !== null) {
            $stmt = $pdo->prepare(
                'SELECT t.chauffeur_id
                 FROM chargements c
                 JOIN tournees t ON t.id = c.tournee_id AND t.entreprise_id = c.entreprise_id
                 WHERE c.entreprise_id = ? AND c.id = ?'
            );
            $stmt->execute([$entrepriseId, $media['chargement_id']]);
            $proprietaire = (string) ($stmt->fetchColumn() ?: '');
        }
        if ($proprietaire !== $userId) {
            Response::error('FORBIDDEN', 'Accès refusé.', 403);
        }
    }

    $relatif = str_replace('\\', '/', (string) $media['chemin']);
    if (str_contains($relatif, '..')) {
        Response::error('MEDIA_NOT_FOUND', 'Média introuvable.', 404);
    }
    $chemin = $mediaRacine() . '/' . ltrim($relatif, '/');
    if (!is_file($chemin)) {
        Response::error('MEDIA_NOT_FOUND', 'Fichier absent.', 404);
    }

    $mime = ($media['type'] ?? 'photo') === 'signature' ? 'image/png' : 'image/jpeg';
    // Perf : `taille=mini` sert la miniature (générée une fois pour les photos anciennes, puis gardée).
    $mini = $request->query('taille') === 'mini';
    if ($mini) {
        $miniature = MiniatureMedia::assurer($chemin);
        if ($miniature !== null) {
            $chemin = $miniature;
            $mime = 'image/jpeg';
        } else {
            $mini = false; // GD absent ou image illisible : l'original est servi
        }
    }
    // Le contenu d'un média ne change jamais : cache d'une semaine, ETag pour la revalidation.
    $etag = '"' . sha1($id . ($mini ? ':mini:' : ':') . filesize($chemin) . ':' . filemtime($chemin)) . '"';
    header('ETag: ' . $etag);
    header('Cache-Control: private, max-age=604800, immutable');
    header('X-Content-Type-Options: nosniff');
    if (trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $etag) {
        http_response_code(304);
        exit;
    }
    http_response_code(200);
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($chemin));
    readfile($chemin);
    exit;
}, ['GET']);
