<?php
declare(strict_types=1);

use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Services\LettreVoitureException;
use PrimeLogistics\Services\LettreVoiturePdf;
use PrimeLogistics\Services\LettreVoitureService;

/**
 * V1.6 — API métier : lettre de voiture (profils de transport, valeurs communes, aperçu, génération, PDF).
 * Le chauffeur n'accède qu'à ses tournées, le préparateur à rien : contrôle toujours côté serveur.
 * Inclus par src/Api/metier.php.
 */

$lvService = static function (array $session, \PDO $pdo): LettreVoitureService {
    return new LettreVoitureService($pdo, (string) $session['entreprise_id'], dirname(__DIR__, 3) . '/storage/medias');
};

/** Exécute un traitement et traduit un refus métier en réponse d'erreur propre (jamais de trace technique). */
$lvEstMigrationManquante = static function (\PDOException $e): bool {
    $sqlState = (string) $e->getCode();
    $driverCode = (int) ($e->errorInfo[1] ?? 0);

    return in_array($sqlState, ['42S02', '42S22'], true) || in_array($driverCode, [1146, 1054], true);
};
$lvProtege = static function (callable $travail) use ($lvEstMigrationManquante): void {
    try {
        $travail();
    } catch (LettreVoitureException $e) {
        Response::error($e->codeApi, $e->getMessage(), $e->http, $e->details);
    } catch (\PDOException $e) {
        if ($lvEstMigrationManquante($e)) {
            Response::error('MIGRATION_REQUISE', 'La lettre de voiture nécessite la migration 024.', 503);
        }
        (new \PrimeLogistics\Support\Logger(dirname(__DIR__, 3) . '/storage/logs'))
            ->log('error', 'lettrevoiture SQL : ' . $e->getMessage(), ['code' => (string) $e->getCode(), 'driver' => (int) ($e->errorInfo[1] ?? 0)]);
        Response::error('DB_ERROR', 'Erreur technique sur la lettre de voiture.', 500);
    }
};

/** Chauffeur concerné : lui-même, ou (encadrement) un chauffeur de son entreprise. */
$lvChauffeurCible = static function (array $session, LettreVoitureService $service, array $payload): string {
    $moi = (string) $session['utilisateur']['id'];
    $role = (string) $session['utilisateur']['role'];
    $demande = is_string($payload['chauffeur_id'] ?? null) ? trim((string) $payload['chauffeur_id']) : '';
    if ($role === 'chauffeur' || $demande === '' || $demande === $moi) {
        return $moi;
    }
    if (!$service->utilisateurDeEntreprise($demande)) {
        Response::error('USER_NOT_FOUND', 'Chauffeur introuvable.', 404);
    }

    return $demande;
};

$router->register('transport.profil', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvProtege, $lvChauffeurCible): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $lvProtege(static function () use ($request, $session, $pdoDeSession, $lvService, $lvChauffeurCible): void {
        $service = $lvService($session, $pdoDeSession($session));
        $cible = $lvChauffeurCible($session, $service, $request->json());
        Response::success($service->profil($cible) + ['chauffeur_id' => $cible]);
    });
});

$router->register('transport.profil.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvProtege, $lvChauffeurCible): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $lvProtege(static function () use ($request, $session, $pdoDeSession, $lvService, $lvChauffeurCible): void {
        $payload = $request->json();
        $service = $lvService($session, $pdoDeSession($session));
        $cible = $lvChauffeurCible($session, $service, $payload);
        $service->enregistrerProfil($cible, is_array($payload['profil'] ?? null) ? $payload['profil'] : []);
        Response::success($service->profil($cible) + ['chauffeur_id' => $cible]);
    });
});

$router->register('transport.defaut', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvProtege): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $lvProtege(static function () use ($session, $pdoDeSession, $lvService): void {
        Response::success(['defaut' => $lvService($session, $pdoDeSession($session))->communes()]);
    });
});

$router->register('transport.defaut.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvProtege): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $lvProtege(static function () use ($request, $session, $pdoDeSession, $lvService): void {
        $payload = $request->json();
        $service = $lvService($session, $pdoDeSession($session));
        $service->enregistrerCommunes(is_array($payload['defaut'] ?? null) ? $payload['defaut'] : []);
        Response::success(['defaut' => $service->communes()]);
    });
});

$lvQuantites = static function (mixed $brut): array {
    $q = [];
    foreach (is_array($brut) ? $brut : [] as $lieuId => $v) {
        if (is_string($lieuId) && is_array($v)) {
            $q[$lieuId] = ['cagettes' => $v['cagettes'] ?? null, 'poids_kg' => $v['poids_kg'] ?? null];
        }
    }

    return $q;
};

$router->register('lettrevoiture.apercu', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvProtege, $lvQuantites): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $lvProtege(static function () use ($request, $session, $pdoDeSession, $lvService, $lvQuantites): void {
        $payload = $request->json();
        $service = $lvService($session, $pdoDeSession($session));
        $ap = $service->apercu($payload, (string) $session['utilisateur']['role'], (string) $session['utilisateur']['id'], $lvQuantites($payload['quantites'] ?? null));
        Response::success([
            'donnees' => $ap['donnees'],
            'manquants' => $ap['manquants'],
            'empreinte' => $ap['empreinte'],
            'affectation_id' => $ap['affectation_id'],
            'livraisons' => $ap['livraisons'],
        ]);
    });
});

$router->register('lettrevoiture.generer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvProtege, $lvQuantites): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $lvProtege(static function () use ($request, $session, $pdoDeSession, $lvService, $lvQuantites): void {
        $payload = $request->json();
        $service = $lvService($session, $pdoDeSession($session));
        $lettre = $service->generer($payload, (string) $session['utilisateur']['role'], (string) $session['utilisateur']['id'], $lvQuantites($payload['quantites'] ?? null));
        Response::success(['lettre' => $lettre]);
    });
});

$router->register('lettrevoiture.liste', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvProtege): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $lvProtege(static function () use ($request, $session, $pdoDeSession, $lvService): void {
        $service = $lvService($session, $pdoDeSession($session));
        Response::success(['lettres' => $service->liste($request->json(), (string) $session['utilisateur']['role'], (string) $session['utilisateur']['id'])]);
    });
});

// PDF : même contrôle d'origine que medias.get ; jamais mis en cache partagé.
$router->register('lettrevoiture.pdf', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lvService, $lvEstMigrationManquante): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher', 'chauffeur']);
    $rawId = $request->query('id');
    $id = is_string($rawId) ? strtolower(trim($rawId)) : '';
    if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id) !== 1) {
        Response::error('INVALID_ID', 'Identifiant invalide.', 400);
    }
    try {
        $service = $lvService($session, $pdoDeSession($session));
        $lettre = $service->lettre($id, (string) $session['utilisateur']['role'], (string) $session['utilisateur']['id']);
        $contenu = LettreVoiturePdf::generer($lettre);
    } catch (LettreVoitureException $e) {
        Response::error($e->codeApi, $e->getMessage(), $e->http, $e->details);
    } catch (\PDOException $e) {
        if ($lvEstMigrationManquante($e)) {
            Response::error('MIGRATION_REQUISE', 'La lettre de voiture nécessite la migration 024.', 503);
        }
        (new \PrimeLogistics\Support\Logger(dirname(__DIR__, 3) . '/storage/logs'))
            ->log('error', 'lettrevoiture.pdf SQL : ' . $e->getMessage(), ['code' => (string) $e->getCode()]);
        Response::error('DB_ERROR', 'Erreur lors de la génération du PDF.', 500);
    }
    $nom = 'Lettre-de-voiture_' . preg_replace('/[^A-Za-z0-9-]/', '', (string) $lettre['numero']) . '.pdf';
    http_response_code(200);
    header('Content-Type: application/pdf');
    header('Content-Disposition: attachment; filename="' . $nom . '"');
    header('Content-Length: ' . strlen($contenu));
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    echo $contenu;
    exit;
}, ['GET']);
