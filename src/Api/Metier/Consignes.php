<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\ConsignesRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\PointsAffectationRepository;
use PrimeLogistics\Services\Livraison\Activites;
use PrimeLogistics\Services\ScheduleFileService;

/** V1.7.0.2 — API métier : consignes (soldes par client, mouvements, correction, export). */

$consigneUuid = static function (mixed $v): ?string {
    $v = is_string($v) ? strtolower(trim($v)) : '';

    return preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $v) === 1 ? $v : null;
};

/** Clients dont un solde n'est pas nul, du plus grand total au plus petit, et totaux par contenant. */
$consignesSoldes = static function (\PDO $pdo, string $entrepriseId): array {
    if (!ConsignesRepository::tablePresente($pdo)) {
        return ['totaux' => [], 'clients' => [], 'a_relancer' => 0, 'total' => 0];
    }
    $st = $pdo->prepare('SELECT id, nom FROM lieux WHERE entreprise_id = ?');
    $st->execute([$entrepriseId]);
    $noms = array_column($st->fetchAll(\PDO::FETCH_ASSOC), 'nom', 'id');
    $limite = (new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))
        ->modify('-' . ConsignesRepository::JOURS_RELANCE . ' days')->format('Y-m-d H:i:s');

    $clients = [];
    $totaux = [];
    foreach ((new ConsignesRepository($pdo, $entrepriseId))->soldes() as $s) {
        $id = $s['lieu_id'];
        $clients[$id] ??= ['lieu_id' => $id, 'nom' => (string) ($noms[$id] ?? 'Point supprimé'), 'total' => 0,
            'articles' => [], 'derniere_reprise' => null, 'premier_mouvement' => null];
        $c = &$clients[$id];
        if ($s['derniere_reprise'] !== null && ($c['derniere_reprise'] === null || $s['derniere_reprise'] > $c['derniere_reprise'])) {
            $c['derniere_reprise'] = $s['derniere_reprise'];
        }
        if ($c['premier_mouvement'] === null || $s['premier'] < $c['premier_mouvement']) {
            $c['premier_mouvement'] = $s['premier'];
        }
        if ($s['solde'] !== 0) {
            $c['articles'][] = ['code' => $s['code'], 'libelle' => $s['libelle'], 'solde' => $s['solde']];
            $c['total'] += $s['solde'];
            $totaux[$s['code']] ??= ['code' => $s['code'], 'libelle' => $s['libelle'], 'solde' => 0];
            $totaux[$s['code']]['solde'] += $s['solde'];
        }
        unset($c);
    }
    $clients = array_values(array_filter($clients, static fn (array $c): bool => $c['articles'] !== []));
    foreach ($clients as &$c) {
        $depuis = $c['derniere_reprise'] ?? $c['premier_mouvement'];
        $c['a_relancer'] = $c['total'] > 0 && $depuis !== null && $depuis < $limite;
    }
    unset($c);
    usort($clients, static fn (array $a, array $b): int => $b['total'] <=> $a['total'] ?: strcmp($a['nom'], $b['nom']));
    $totaux = array_values($totaux);
    usort($totaux, static fn (array $a, array $b): int => $b['solde'] <=> $a['solde']);

    return [
        'totaux' => $totaux,
        'clients' => $clients,
        'total' => array_sum(array_column($totaux, 'solde')),
        'a_relancer' => count(array_filter($clients, static fn (array $c): bool => $c['a_relancer'])),
    ];
};

/** Contenants connus : ceux des protocoles actifs de l'activité, puis ceux des mouvements. */
$consignesArticles = static function (\PDO $pdo, string $entrepriseId): array {
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    $codes = Activites::codesProtocoles((string) ($entreprise['activite'] ?? ''));
    $actifs = (new LivraisonsRepository($pdo, $entrepriseId))->protocolesActifs();
    $articles = [];
    foreach ($codes as $code) {
        foreach ($actifs[$code]['definition']['etapes'] ?? [] as $etape) {
            foreach ($etape['actions'] ?? [] as $action) {
                if (($action['bloc'] ?? '') !== 'compteur_liste') {
                    continue;
                }
                foreach ($action['articles'] ?? [] as $article) {
                    $articles[(string) $article['code']] ??= ['code' => (string) $article['code'], 'libelle' => (string) $article['libelle'], 'actif' => !empty($article['actif'])];
                }
            }
        }
    }

    return $articles;
};

$router->register('consignes.soldes', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $consignesSoldes): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    Response::success($consignesSoldes($pdoDeSession($session), (string) $session['entreprise_id']));
});

$router->register('consignes.client', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $consigneUuid, $consignesArticles): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $lieuId = $consigneUuid($payload['lieu_id'] ?? null);
    $st = $pdo->prepare('SELECT nom FROM lieux WHERE entreprise_id = ? AND id = ?');
    $st->execute([$entrepriseId, (string) $lieuId]);
    $nom = $st->fetchColumn();
    if ($lieuId === null || $nom === false) {
        Response::error('PLACE_NOT_FOUND', 'Client introuvable.', 404);
    }
    $avant = is_string($payload['avant'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $payload['avant']) === 1
        ? $payload['avant'] : null;
    $soldes = [];
    $page = ['mouvements' => [], 'suite' => null];
    if (ConsignesRepository::tablePresente($pdo)) {
        $repo = new ConsignesRepository($pdo, $entrepriseId);
        $soldes = array_map(static fn (array $s): array => ['code' => $s['code'], 'libelle' => $s['libelle'], 'solde' => $s['solde']], $repo->soldes([$lieuId]));
        $page = $repo->mouvements($lieuId, $avant);
    }
    Response::success([
        'lieu' => ['id' => $lieuId, 'nom' => (string) $nom],
        'soldes' => $soldes,
        'articles' => array_values($consignesArticles($pdo, $entrepriseId)),
    ] + $page);
});

$router->register('consignes.corriger', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $consigneUuid, $consignesArticles): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $lieuId = $consigneUuid($payload['lieu_id'] ?? null);
    $code = is_string($payload['article_code'] ?? null) ? trim($payload['article_code']) : '';
    $solde = $payload['solde'] ?? null;
    $note = is_string($payload['note'] ?? null) ? mb_substr(trim($payload['note']), 0, 200) : '';
    if ($lieuId === null || $code === '' || !is_int($solde) || $solde < -9999 || $solde > 9999) {
        Response::error('INVALID_INPUT', 'Données invalides.', 400);
    }
    if ($note === '') {
        Response::error('NOTE_REQUIRED', 'Écrivez la raison de la correction.', 400);
    }
    if (!ConsignesRepository::tablePresente($pdo)) {
        Response::error('MIGRATION_REQUIRED', 'La base doit être mise à jour (migration 028).', 409);
    }
    $repo = new ConsignesRepository($pdo, $entrepriseId);
    $libelle = $consignesArticles($pdo, $entrepriseId)[$code]['libelle'] ?? null;
    if ($libelle === null) {
        foreach ($repo->soldes([$lieuId]) as $s) {
            $libelle = $s['code'] === $code ? $s['libelle'] : $libelle;
        }
    }
    if ($libelle === null) {
        Response::error('CONTAINER_NOT_FOUND', 'Contenant inconnu.', 404);
    }
    $maintenant = (new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d H:i:s');
    $ecart = $repo->corriger($lieuId, $code, $libelle, $solde, $note, (string) ($session['utilisateur']['nom'] ?? ''), $maintenant);
    if ($ecart === null) {
        Response::error('PLACE_NOT_FOUND', 'Client introuvable.', 404);
    }
    Response::success(['ecart' => $ecart]);
});

$router->register('consignes.export', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $consignesSoldes): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $donnees = $consignesSoldes($pdoDeSession($session), (string) $session['entreprise_id']);
    $jour = static fn (?string $d): string => $d === null ? '' : (new \DateTimeImmutable($d))->format('d/m/Y');
    $table = [['Client', 'Contenant', 'Solde', 'Dernière reprise', 'À relancer']];
    foreach ($donnees['clients'] as $client) {
        foreach ($client['articles'] as $article) {
            $table[] = [
                ScheduleFileService::neutraliserFormule($client['nom']),
                ScheduleFileService::neutraliserFormule($article['libelle']),
                (string) $article['solde'],
                $jour($client['derniere_reprise']),
                $client['a_relancer'] ? 'Oui' : '',
            ];
        }
    }
    try {
        $octets = (new ScheduleFileService())->buildXlsx($table);
    } catch (\RuntimeException $erreur) {
        Response::error('EXCEL_UNAVAILABLE', $erreur->getMessage(), 422);
    }
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Length: ' . strlen($octets));
    header('Content-Disposition: attachment; filename="consignes-' . date('Y-m-d') . '.xlsx"');
    header('Cache-Control: private, no-store');
    echo $octets;
    exit;
});

$router->register('consignes.tournee', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $consigneUuid): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $chauffeurId = (string) $session['utilisateur']['id'];
    $tourneeId = $consigneUuid($payload['tournee_id'] ?? null);
    $affectationId = $consigneUuid($payload['affectation_id'] ?? null);

    $tournee = null;
    if ($tourneeId !== null) {
        $st = $pdo->prepare('SELECT id, affectation_id FROM tournees WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ?');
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
        $st->execute([$entrepriseId, $tournee['id']]);
        foreach ($st->fetchAll(\PDO::FETCH_COLUMN) as $lieuId) {
            $lieux[(string) $lieuId] = true;
        }
    }
    $soldes = [];
    if (ConsignesRepository::tablePresente($pdo)) {
        // Un client sans mouvement a un solde connu et nul.
        foreach (array_keys($lieux) as $lieuId) {
            $soldes[(string) $lieuId] = [];
        }
        foreach ((new ConsignesRepository($pdo, $entrepriseId))->soldes(array_map('strval', array_keys($lieux))) as $s) {
            $soldes[$s['lieu_id']][$s['code']] = $s['solde'];
        }
    }
    Response::success(['soldes' => (object) array_map(static fn (array $s): object => (object) $s, $soldes)]);
});
