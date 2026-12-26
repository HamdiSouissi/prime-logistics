<?php
declare(strict_types=1);

use PrimeLogistics\Services\Livraison\AttenteBureau;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SignalementsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\UnitesRepository;
use PrimeLogistics\Services\Livraison\AlerteBureau;
use PrimeLogistics\Services\ScheduleFileService;
use PrimeLogistics\Support\Logger;

/** V1.7.0.3 — API métier : signalements de terrain et bacs rendus au dépôt. */

$signalUuid = static fn (mixed $v): ?string => is_string($v) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v) === 1
    ? strtolower($v) : null;

$signalRepo = static function (\PDO $pdo, array $session): SignalementsRepository {
    return SignalementsRepository::pourActivite($pdo, (string) $session['entreprise_id']);
};

/** Notification aux admins et dispatchers ; « prevenu » n'est noté que si un envoi a réussi. */
$signalPrevenir = static function (\PDO $pdo, string $entrepriseId, string $auteurId, array $s): void {
    $titre = $s['type'] === 'temperature' ? 'Température hors plage' : 'Scellé rompu ou absent';
    $corps = implode(' · ', array_filter([
        $s['chauffeur_nom'],
        $s['lieu_nom'] ?? 'Chargement au dépôt',
        $s['valeur'] !== null ? str_replace('.', ',', (string) (float) $s['valeur']) . ' °C' : null,
    ]));
    AlerteBureau::envoyer(
        $pdo, $entrepriseId, $auteurId, (string) $s['id'], $titre, $corps, '/?ecran=signalements',
        'signal-' . substr(str_replace('-', '', (string) $s['id']), 0, 12),
        static function () use ($pdo, $entrepriseId, $s): void {
            (new SignalementsRepository($pdo, $entrepriseId))->ajouterSuivi((string) $s['id'], 'prevenu', null, 'Bureau prévenu');
        }
    );
};

$router->register('signalements.envoyer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $signalUuid, $signalRepo, $signalPrevenir): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $p = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $userId = (string) $session['utilisateur']['id'];
    $id = $signalUuid($p['id'] ?? null);
    $tourneeId = $signalUuid($p['tournee_id'] ?? null);
    $arretId = $signalUuid($p['arret_id'] ?? null);
    $type = in_array($p['type'] ?? null, ['temperature', 'scelle'], true) ? (string) $p['type'] : null;
    $moment = in_array($p['moment'] ?? null, ['chargement', 'livraison'], true) ? (string) $p['moment'] : null;
    if ($id === null || $tourneeId === null || $type === null || $moment === null) {
        Response::error('INVALID_REPORT', 'Signalement invalide.', 400);
    }

    $st = $pdo->prepare(
        'SELECT t.chauffeur_id, ' . TourneesRepository::SQL_NOM . ' AS tournee_nom, u.nom AS chauffeur_nom
         FROM tournees t
         LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
         WHERE t.entreprise_id = ? AND t.id = ?'
    );
    $st->execute([$entrepriseId, $tourneeId]);
    $tournee = $st->fetch(\PDO::FETCH_ASSOC);
    if ($tournee === false) {
        Response::error('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if ((string) $tournee['chauffeur_id'] !== $userId) {
        Response::error('FORBIDDEN', 'Cette tournée ne vous appartient pas.', 403);
    }

    $arret = null;
    if ($arretId !== null) {
        $st = $pdo->prepare(
            'SELECT a.id, a.lieu_id, a.position, COALESCE(l.nom, a.lieu_nom) AS lieu_nom
             FROM arrets a LEFT JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.tournee_id = ? AND a.id = ?'
        );
        $st->execute([$entrepriseId, $tourneeId, $arretId]);
        $arret = $st->fetch(\PDO::FETCH_ASSOC) ?: null;
    }

    // Une valeur douteuse est ignorée : la preuve n'est jamais refusée.
    $decimal = static fn (mixed $v): ?string => (is_int($v) || is_float($v)) && $v >= -60 && $v <= 60 ? number_format((float) $v, 1, '.', '') : null;
    $texte = static fn (mixed $v, int $max): ?string => is_string($v) && trim($v) !== '' ? mb_substr(trim($v), 0, $max) : null;
    $bacs = array_slice(array_values(array_filter(array_map(
        static fn (mixed $c): ?string => $texte($c, 64),
        is_array($p['bacs'] ?? null) ? $p['bacs'] : []
    ))), 0, 500);
    $instant = is_string($p['releve_le'] ?? null) ? strtotime($p['releve_le']) : false;
    $champs = [
        'valeur' => $type === 'temperature' ? $decimal($p['valeur'] ?? null) : null,
        'decision' => in_array($p['decision'] ?? null, ['refuse', 'accepte', 'laisse'], true) ? (string) $p['decision'] : null,
        'note' => $texte($p['note'] ?? null, 200),
        'bacs' => (string) json_encode($bacs, JSON_UNESCAPED_UNICODE),
        'media_id' => $signalUuid($p['media_id'] ?? null),
    ];
    $auteur = (string) ($tournee['chauffeur_nom'] ?? $session['utilisateur']['nom'] ?? '');
    $identite = [
        'id' => $id, 'type' => $type, 'moment' => $moment, 'tournee_id' => $tourneeId,
        'arret_id' => $arret['id'] ?? null, 'lieu_id' => $arret['lieu_id'] ?? null, 'chauffeur_id' => $userId,
        'livraison_id' => $signalUuid($p['livraison_id'] ?? null), 'chargement_id' => $signalUuid($p['chargement_id'] ?? null),
        'lieu_nom' => $texte($arret['lieu_nom'] ?? null, 160), 'tournee_nom' => $tournee['tournee_nom'] ?? 'Tournée libre',
        'chauffeur_nom' => $tournee['chauffeur_nom'], 'arret_position' => isset($arret['position']) ? (int) $arret['position'] : null,
        'zone' => $texte($p['zone'] ?? null, 40), 'zone_libelle' => $texte($p['zone_libelle'] ?? null, 40),
        'seuil_min' => $decimal($p['seuil_min'] ?? null), 'seuil_max' => $decimal($p['seuil_max'] ?? null),
        'releve_le' => date('Y-m-d H:i:s', $instant === false ? time() : $instant),
    ];
    $repo = $signalRepo($pdo, $session);
    $nouveau = null;

    Repository::enTransaction($pdo, static function () use ($repo, $id, $userId, $identite, $champs, $auteur, &$nouveau): void {
        $existant = $repo->trouver($id);
        if ($existant === null) {
            if ($repo->idPris($id)) {
                (new Logger(__DIR__ . '/../../../storage/logs'))->log('warning', 'signalement : identifiant d’une autre entreprise', ['id' => $id]);

                return;
            }
            $nouveau = $identite + $champs;
            $repo->creer($nouveau);
            $repo->ajouterSuivi($id, 'signale', $auteur, null, $nouveau['releve_le']);

            return;
        }
        if ((string) $existant['chauffeur_id'] !== $userId) {
            return;
        }
        $avant = $existant['valeur'] === null ? null : number_format((float) $existant['valeur'], 1, '.', '');
        $champs['valeur'] ??= $avant;
        $ecarts = [];
        if ($avant !== $champs['valeur']) {
            $ecarts[] = 'Valeur ' . str_replace('.', ',', (string) $avant) . ' → ' . str_replace('.', ',', (string) $champs['valeur']) . ' °C';
        }
        if ((string) $existant['decision'] !== (string) $champs['decision']) {
            $ecarts[] = 'Décision modifiée';
        }
        if ((string) $existant['note'] !== (string) $champs['note']) {
            $ecarts[] = 'Note modifiée';
        }
        // Envoi répété à l'identique : rien ne change. Après la clôture, seul le suivi s'enrichit.
        if ((string) $existant['statut'] !== 'clos') {
            $repo->corriger($id, $champs);
        }
        if ($ecarts === []) {
            return;
        }
        $detail = implode(' · ', $ecarts);
        if ((string) $existant['statut'] === 'clos') {
            // Une correction déjà notée (envoi répété) n'est pas ajoutée deux fois.
            foreach ($repo->suivi($id) as $ligne) {
                if ($ligne['genre'] === 'corrige' && $ligne['detail'] === $detail) {
                    return;
                }
            }
        }
        $repo->ajouterSuivi($id, 'corrige', $auteur, $detail);
    });

    if ($nouveau !== null) {
        $signalPrevenir($pdo, $entrepriseId, $userId, $nouveau);
    }
    Response::success(['id' => $id]);
});

$router->register('signalements.liste', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $signalRepo): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $page = max(1, (int) ($request->json()['page'] ?? 1));
    $repo = $signalRepo($pdoDeSession($session), $session);
    $lignes = $repo->liste($page);
    Response::success([
        'signalements' => array_map(SignalementsRepository::vue(...), $lignes),
        'compteurs' => $repo->compteurs(),
        'page' => $page,
        'suite' => count($lignes) === SignalementsRepository::PAR_PAGE,
    ]);
});

$router->register('signalements.ouvrir', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $signalRepo, $signalUuid): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $id = $signalUuid($request->json()['id'] ?? null);
    $pdo = $pdoDeSession($session);
    $repo = $signalRepo($pdo, $session);
    $s = $id !== null ? $repo->trouver($id) : null;
    if ($s === null || !$repo->deLaFamille($s)) {
        Response::error('REPORT_NOT_FOUND', 'Signalement introuvable.', 404);
    }
    // « Voir en tant que » : lecture seule, rien n'est écrit.
    if (empty($session['apercu'])) {
        $repo->ouvrir($id, (string) ($session['utilisateur']['nom'] ?? ''));
        $s = $repo->trouver($id) ?? $s;
    }
    $telephone = null;
    if ($s['chauffeur_id'] !== null) {
        $st = $pdo->prepare('SELECT * FROM utilisateurs WHERE entreprise_id = ? AND id = ?');
        $st->execute([(string) $session['entreprise_id'], $s['chauffeur_id']]);
        $telephone = ($st->fetch(\PDO::FETCH_ASSOC) ?: [])['telephone'] ?? null;
    }
    // Réserve : le numéro de quai de l'arrêt et, s'il y en a une, la lettre de voiture à ouvrir.
    $reserve = [];
    if ($s['type'] === 'reserve' && $s['arret_id'] !== null) {
        $etats = AttenteBureau::etats($pdo, (string) $session['entreprise_id'], [(string) $s['arret_id']]);
        $reserve['quai'] = $etats[(string) $s['arret_id']]['quai'] ?? null;
        if ($pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lettres_voiture'")->fetchColumn() > 0) {
            $st = $pdo->prepare(
                "SELECT v.type, v.tournee_id, v.affectation_id, v.lieu_id FROM lettres_voiture v
                 JOIN tournees t ON t.entreprise_id = v.entreprise_id AND (v.tournee_id = t.id OR v.affectation_id = t.affectation_id)
                 WHERE v.entreprise_id = ? AND v.statut = 'valide' AND t.id = ? AND (v.type = 'tournee' OR v.lieu_id = ?) LIMIT 1"
            );
            $st->execute([(string) $session['entreprise_id'], $s['tournee_id'], $s['lieu_id']]);
            $v = $st->fetch(\PDO::FETCH_ASSOC);
            if ($v !== false) {
                $reserve['lettre'] = ['type' => $v['type'], 'tourneeId' => $v['tournee_id'], 'affectationId' => $v['affectation_id'], 'lieuId' => $v['lieu_id']];
            }
        }
    }
    // Écart au dépôt : unité concernée (contenu, source Scannée/Pointée, photo d'ensemble de l'enlèvement).
    if ($s['type'] === 'ecart') {
        $codes = json_decode((string) ($s['bacs'] ?? '[]'), true);
        $codeUnite = is_array($codes) && isset($codes[0]) ? (string) $codes[0] : '';
        $unite = null;
        if ($codeUnite !== '' && !empty($s['tournee_id'])) {
            $stU = $pdo->prepare(
                'SELECT id, code, libelle, poids_g, source, statut_le, depot_etat, depot_le, depot_note, arret_id
                 FROM unites WHERE entreprise_id = ? AND tournee_id = ? AND code = ? LIMIT 1'
            );
            $stU->execute([(string) $session['entreprise_id'], $s['tournee_id'], $codeUnite]);
            $unite = $stU->fetch(\PDO::FETCH_ASSOC) ?: null;
        }
        $photoEnsembleId = null;
        $arretRef = $unite['arret_id'] ?? $s['arret_id'] ?? null;
        if ($arretRef !== null) {
            $stM = $pdo->prepare(
                "SELECT m.id FROM medias m
                 JOIN livraisons l ON l.id = m.livraison_id AND l.entreprise_id = m.entreprise_id
                 WHERE m.entreprise_id = ? AND l.arret_id = ? AND m.action = 'photo_ensemble' AND m.recu_le IS NOT NULL
                 ORDER BY m.pris_le DESC LIMIT 1"
            );
            $stM->execute([(string) $session['entreprise_id'], $arretRef]);
            $photoEnsembleId = $stM->fetchColumn() ?: null;
        }
        $reserve['ecart'] = [
            'code' => $codeUnite,
            'contenu' => $unite['libelle'] ?? null,
            'poids_g' => isset($unite['poids_g']) && $unite['poids_g'] !== null ? (int) $unite['poids_g'] : null,
            'source' => $unite['source'] ?? null,
            'enlevee_le' => $unite['statut_le'] ?? null,
            'depot_etat' => $unite['depot_etat'] ?? $s['motif'] ?? null,
            'depot_le' => $unite['depot_le'] ?? $s['releve_le'] ?? null,
            'photo_ensemble_id' => $photoEnsembleId,
        ];
    }
    Response::success([
        'signalement' => SignalementsRepository::vue($s) + ['chauffeur_tel' => $telephone],
        'suivi' => $repo->suivi($id),
    ] + $reserve);
});

$router->register('signalements.clore', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $signalRepo, $signalUuid): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $p = $request->json();
    $id = $signalUuid($p['id'] ?? null);
    $suite = is_string($p['suite'] ?? null) ? trim($p['suite']) : '';
    if (mb_strlen($suite) < 3 || mb_strlen($suite) > 500) {
        Response::error('INVALID_FOLLOWUP', 'Décrivez la suite donnée (3 à 500 caractères).', 400);
    }
    $repo = $signalRepo($pdoDeSession($session), $session);
    $trouve = $id === null ? null : $repo->trouver($id);
    if ($trouve === null || !$repo->deLaFamille($trouve)) {
        Response::error('REPORT_NOT_FOUND', 'Signalement introuvable.', 404);
    }
    if (!$repo->clore($id, $suite, (string) ($session['utilisateur']['nom'] ?? ''))) {
        Response::error('REPORT_CLOSED', 'Ce signalement est déjà clos.', 409);
    }
    Response::success(['id' => $id, 'statut' => 'clos']);
});

$router->register('signalements.export', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $signalRepo): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $repo = $signalRepo($pdoDeSession($session), $session);
    $virgule = static fn (mixed $v): string => $v === null ? '' : str_replace('.', ',', (string) (float) $v);
    $heure = static fn (?string $d): string => $d === null ? '' : (new \DateTimeImmutable($d))->format('d/m/Y H:i');
    $propre = static fn (mixed $v): string => ScheduleFileService::neutraliserFormule((string) $v);
    $envoyer = static function (array $table, string $nom): never {
        try {
            $octets = (new ScheduleFileService())->buildXlsx($table);
        } catch (\RuntimeException $erreur) {
            Response::error('EXCEL_UNAVAILABLE', $erreur->getMessage(), 422);
        }
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Length: ' . strlen($octets));
        header('Content-Disposition: attachment; filename="' . $nom . '-' . date('Y-m-d') . '.xlsx"');
        header('Cache-Control: private, no-store');
        echo $octets;
        exit;
    };
    if ($repo->estEcarts()) {
        $table = [['Date', 'Situation', 'Unité', 'Expéditeur', 'Tournée', 'Chauffeur', 'Note', 'Statut', 'Suite donnée', 'Clos le', 'Clos par']];
        foreach ($repo->tous() as $s) {
            $table[] = [
                $heure($s['releve_le']),
                $s['motif'] === 'remis_tiers' ? 'Remise à un tiers' : 'Introuvable',
                $propre(implode(', ', json_decode((string) ($s['bacs'] ?? '[]'), true) ?: [])),
                $propre($s['lieu_nom']), $propre($s['tournee_nom']), $propre($s['chauffeur_nom']), $propre($s['note']),
                ['nouveau' => 'Nouvel écart', 'en_cours' => 'En cours', 'clos' => 'Clos'][$s['statut']] ?? '',
                $propre($s['suite']), $heure($s['clos_le']), $propre($s['clos_par_nom']),
            ];
        }
        $envoyer($table, 'ecarts-depot');
    }
    if ($repo->estReserves()) {
        $signataires = $repo->signataires();
        $table = [['Date', 'Type', 'Palette', 'Client', 'Tournée', 'Chauffeur', 'Description', 'Signée par', 'Statut', 'Suite donnée', 'Clos le', 'Clos par']];
        foreach ($repo->tous() as $s) {
            $table[] = [
                $heure($s['releve_le']), $propre($s['motif']), $propre(implode(', ', json_decode((string) ($s['bacs'] ?? '[]'), true) ?: [])),
                $propre($s['lieu_nom']), $propre($s['tournee_nom']), $propre($s['chauffeur_nom']), $propre($s['note']),
                $propre($signataires[$s['id']] ?? ''),
                ['nouveau' => 'Nouvelle', 'en_cours' => 'En cours', 'clos' => 'Close'][$s['statut']] ?? '',
                $propre($s['suite']), $heure($s['clos_le']), $propre($s['clos_par_nom']),
            ];
        }
        $envoyer($table, 'reserves');
    }
    $table = [['Relevé le', 'Type', 'Moment', 'Point', 'Tournée', 'Chauffeur', 'Zone', 'Valeur (°C)', 'Plage (°C)', 'Bacs', 'Décision', 'Note', 'Statut', 'Suite donnée', 'Clos le', 'Clos par']];
    foreach ($repo->tous() as $s) {
        $table[] = [
            $heure($s['releve_le']),
            $s['type'] === 'temperature' ? 'Température hors plage' : 'Scellé rompu ou absent',
            $s['moment'] === 'chargement' ? 'Chargement' : 'Livraison',
            $propre($s['lieu_nom'] ?? 'Dépôt'), $propre($s['tournee_nom']), $propre($s['chauffeur_nom']), $propre($s['zone_libelle']),
            $virgule($s['valeur']),
            $s['seuil_min'] === null ? '' : $virgule($s['seuil_min']) . ' à ' . $virgule($s['seuil_max']),
            $propre(implode(', ', json_decode((string) ($s['bacs'] ?? '[]'), true) ?: [])),
            ['refuse' => 'Bacs refusés', 'accepte' => 'Accepté avec signalement', 'laisse' => 'Laissé au dépôt'][$s['decision']] ?? '',
            $propre($s['note']),
            ['nouveau' => 'Nouveau', 'en_cours' => 'En cours', 'clos' => 'Clos'][$s['statut']] ?? '',
            $propre($s['suite']), $heure($s['clos_le']), $propre($s['clos_par_nom']),
        ];
    }
    $envoyer($table, 'signalements');
});

$router->register('unites.rendre', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $signalUuid): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $p = $request->json();
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $tourneeId = $signalUuid($p['tournee_id'] ?? null);
    $ids = is_array($p['ids'] ?? null) ? array_slice(array_values(array_unique(array_filter(array_map($signalUuid, $p['ids'])))), 0, 500) : [];
    // Absents des anciens envois encore en file sur un téléphone.
    $codes = is_array($p['codes'] ?? null) ? array_slice(array_values(array_unique(array_filter(array_map(
        static fn (mixed $v): string => is_string($v) ? mb_substr(trim((string) preg_replace('/[\x00-\x1F\x7F]+/', '', $v)), 0, 64) : '',
        $p['codes']
    ), static fn (string $code): bool => $code !== ''))), 0, 500) : [];
    $st = $pdo->prepare('SELECT 1 FROM tournees WHERE entreprise_id = ? AND id = ? AND chauffeur_id = ?');
    $st->execute([$entrepriseId, $tourneeId, (string) $session['utilisateur']['id']]);
    if ($tourneeId === null || $st->fetchColumn() === false) {
        Response::error('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    Response::success(['rendus' => (new UnitesRepository($pdo, $entrepriseId))->rendre($tourneeId, $ids, $codes)]);
});
