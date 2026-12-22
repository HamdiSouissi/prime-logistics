<?php
declare(strict_types=1);

/**
 * V1.7 — Forfaits : migration 025, statuts, fonctions et limites sur les vraies routes,
 * concurrence, imports, lecture seule, désactivation, entreprise « interne », pannes SQL (M2).
 *
 * Base `prime_logistics_test`, serveur HTTP de test sur le port 8064.
 * Exécution : php tests/ForfaitsTest.php
 */
require __DIR__ . '/support/forfaits-env.php';

use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Security\Roles;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Forfaits\LimiteDepassee;
use PrimeLogistics\Services\Forfaits\Limites;

$banc = new Banc('forfaits-v17', 8064, [], '025');
$demain = date('Y-m-d', strtotime('+1 day'));

$lieu = static fn (int $i): array => ['nom' => 'Point ' . $i, 'adresse' => $i . ' rue de la Paix, Paris',
    'lat' => 48.80 + $i / 1000, 'lng' => 2.30 + $i / 1000, 'type' => 'magasin'];
$lieux = static function (string $entrepriseId, int $combien) use ($banc): array {
    $ids = [];
    for ($i = 0; $i < $combien; $i++) {
        $ids[] = $id = uuid();
        $banc->sql('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$id, $entrepriseId, 'Lieu ' . $i, $i . ' rue Test', 48.8 + $i / 10000, 2.3, 'magasin']);
    }

    return $ids;
};
$typeTournee = static function (string $entrepriseId, array $lieuIds) use ($banc): string {
    $id = uuid();
    $banc->sql('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)', [$id, $entrepriseId, 'Type ' . substr($id, 0, 4)]);
    foreach ($lieuIds as $i => $lieuId) {
        $banc->sql('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)', [$id, $lieuId, $i]);
    }

    return $id;
};

// ------------------------------------------------------------------ 1. Migration
$banc->demarrer();
$anciennes = [];
section('1 · Sans la migration 025, l’application reste utilisable', static function () use ($banc, &$anciennes, $lieu): void {
    $anciennes[] = $e = $banc->entreprise('Ancienne', '', [], ['chef' => 'admin', 'c1' => 'chauffeur']);
    $anciennes[] = $banc->entreprise('Ancienne 2', '', [], ['admin']);
    $chef = $banc->connexion($e['comptes']['chef']['email']);
    $moi = $banc->api('auth.me', [], $chef);
    verifier('auth.me répond', $moi['status'] === 200, $moi['raw']);
    $r = $banc->api('places.save', ['place' => $lieu(1)], $chef);
    verifier('création d’un point', $r['status'] === 200, $r['raw']);
});

section('1 · Migration 025 deux fois : entreprises existantes « interne »', static function () use ($banc, &$anciennes): void {
    $banc->migrer('025');
    $banc->migrer('025');
    $lignes = $banc->sql('SELECT forfait, mode, fin_le, desactive_le FROM abonnements');
    verifier('une ligne par entreprise', count($lignes) === 2, (string) count($lignes));
    foreach ($lignes as $l) {
        verifier('forfait interne, sans fin', $l['forfait'] === 'interne' && $l['fin_le'] === null && $l['desactive_le'] === null);
    }
    $chef = $banc->connexion($anciennes[0]['comptes']['chef']['email']);
    $f = $banc->api('auth.me', [], $chef)['data']['entreprise']['forfait'] ?? [];
    verifier('statut actif, aucune limite', ($f['statut'] ?? '') === 'actif' && array_filter($f['limites'] ?? [1], static fn ($v) => $v !== null) === []);
});

// ------------------------------------------------------------------ 2. Statuts
section('2 · Statut dans tous les cas, avant et après chaque échéance', static function (): void {
    $maintenant = new DateTimeImmutable('2026-03-15 12:00:00');
    $t = static fn (string $delta): string => $maintenant->modify($delta)->format('Y-m-d H:i:s');
    $cas = [
        ['interne, fin passée', ['forfait' => 'interne', 'fin_le' => $t('-1 year')], 'actif'],
        ['essai, 1 s avant la fin', ['forfait' => 'essai', 'fin_le' => $t('+1 second')], 'actif'],
        ['essai, à la fin', ['forfait' => 'essai', 'fin_le' => $t('now')], 'lecture_seule'],
        ['offert, avant', ['forfait' => 'pro', 'mode' => 'offert', 'fin_le' => $t('+1 second')], 'actif'],
        ['offert, après', ['forfait' => 'pro', 'mode' => 'offert', 'fin_le' => $t('-1 second')], 'lecture_seule'],
        ['offert sans fin', ['forfait' => 'pro', 'mode' => 'offert', 'fin_le' => null], 'actif'],
        ['aucun paiement, après', ['forfait' => 'pro', 'mode' => 'aucun', 'fin_le' => $t('-1 second')], 'lecture_seule'],
        ['manuel, avant', ['forfait' => 'pro', 'mode' => 'manuel', 'fin_le' => $t('+1 second')], 'actif'],
        ['manuel, échu 1 s', ['forfait' => 'pro', 'mode' => 'manuel', 'fin_le' => $t('-1 second')], 'tolerance'],
        ['manuel, 15 j moins 1 s', ['forfait' => 'pro', 'mode' => 'manuel', 'fin_le' => $t('-15 days +1 second')], 'tolerance'],
        ['manuel, 15 j', ['forfait' => 'pro', 'mode' => 'manuel', 'fin_le' => $t('-15 days')], 'lecture_seule'],
        ['Stripe actif, période dépassée (webhook en retard)', ['forfait' => 'pro', 'mode' => 'stripe', 'stripe_statut' => 'active', 'fin_le' => $t('-2 days')], 'actif'],
        ['Stripe impayé, 7 j moins 1 s', ['forfait' => 'pro', 'mode' => 'stripe', 'impaye_depuis' => $t('-7 days +1 second')], 'tolerance'],
        ['Stripe impayé, 7 j', ['forfait' => 'pro', 'mode' => 'stripe', 'impaye_depuis' => $t('-7 days')], 'lecture_seule'],
        ['Stripe résilié, période payée en cours', ['forfait' => 'pro', 'mode' => 'stripe', 'stripe_statut' => 'canceled', 'fin_le' => $t('+1 day')], 'actif'],
        ['Stripe résilié, période finie', ['forfait' => 'pro', 'mode' => 'stripe', 'stripe_statut' => 'canceled', 'fin_le' => $t('-1 second')], 'lecture_seule'],
        ['Stripe unpaid, période finie', ['forfait' => 'pro', 'mode' => 'stripe', 'stripe_statut' => 'unpaid', 'fin_le' => $t('-1 second')], 'lecture_seule'],
        ['désactivée, même interne', ['forfait' => 'interne', 'desactive_le' => $t('-1 second')], 'desactivee'],
        ['désactivée, même payante', ['forfait' => 'pro', 'mode' => 'stripe', 'stripe_statut' => 'active', 'desactive_le' => $t('-1 second')], 'desactivee'],
    ];
    foreach ($cas as [$nom, $ligne, $attendu]) {
        $obtenu = ForfaitService::statut($ligne, $maintenant);
        verifier("$nom → $attendu", $obtenu === $attendu, $obtenu);
    }
});

// ------------------------------------------------------------------ 3. Fonctions
$societes = [];
foreach (['essai', 'essentiel', 'pro', 'frais', 'interne'] as $forfait) {
    $societes[$forfait] = $banc->entreprise('F ' . $forfait, $forfait, $forfait === 'essai'
        ? ['fin_le' => date('Y-m-d H:i:s', time() + 86400 * 10)]
        : ($forfait === 'interne' ? [] : ['mode' => 'manuel', 'chauffeurs_max' => 5]), ['chef' => 'admin', 'c1' => 'chauffeur']);
}

section('3 · Chaque fonction avec chaque forfait, sur les vraies routes', static function () use ($banc, $societes): void {
    // Tableau de la consigne (lot 1.3) : forfaits qui ouvrent chaque action.
    $tous = ['essai', 'essentiel', 'pro', 'frais', 'interne'];
    $pro = ['pro', 'frais', 'interne'];
    $frais = ['frais', 'interne'];
    $actions = [
        'repartition.disponibles' => $pro, 'stats.apercu' => $pro, 'stats.tournees' => $pro, 'stats.chauffeurs' => $pro,
        'scan_address' => $pro, 'produits.catalogue' => $pro, 'lettrevoiture.apercu' => $pro,
        'activite.choisir' => $frais, 'preparation.semaine' => $frais, 'produits.modele' => $frais,
        'produits.dernier_import' => $frais, 'stats.magasins' => $frais, 'stats.produits' => $frais,
        'stats.recommandations' => $frais, 'stats.reco.ignorer' => $frais,
        'lettrevoiture.liste' => $tous, 'livraison.config' => $tous,
    ];
    foreach ($societes as $forfait => $e) {
        $chef = $banc->connexion($e['comptes']['chef']['email']);
        foreach ($actions as $action => $ouverts) {
            if (!Roles::declaree($action) || !Roles::permis($action, 'admin')) {
                verifier("$action déclarée pour l’admin", false);
                continue;
            }
            $r = $banc->api($action, [], $chef);
            $ouverte = in_array($forfait, $ouverts, true);
            verifier("$forfait · $action " . ($ouverte ? 'ouverte' : 'refusée'),
                $ouverte ? $r['code'] !== 'FORFAIT_FONCTION' : $r['status'] === 403 && $r['code'] === 'FORFAIT_FONCTION', $r['status'] . ' ' . $r['code']);
        }
        $chauffeur = $banc->connexion($e['comptes']['c1']['email']);
        $r = $banc->api('livraison.preparation', [], $chauffeur);
        verifier("$forfait · livraison.preparation (chauffeur sans tournée commencée)",
            in_array($forfait, $pro, true) ? $r['code'] !== 'FORFAIT_FONCTION' : $r['code'] === 'FORFAIT_FONCTION', $r['code']);
        $r = $banc->api('users.create', ['nom' => 'Prépa', 'email' => "prepa.$forfait@example.test", 'role' => 'preparateur'], $chef);
        verifier("$forfait · rôle préparateur", in_array($forfait, $frais, true) ? $r['status'] === 200 : $r['code'] === 'FORFAIT_FONCTION', $r['status'] . ' ' . $r['code']);
    }
});

// ------------------------------------------------------------------ 4. Limites
$essai = static fn (string $nom, array $abo = [], array $roles = ['chef' => 'admin', 'c1' => 'chauffeur']): array
    => $banc->entreprise($nom, 'essai', $abo + ['fin_le' => date('Y-m-d H:i:s', time() + 86400 * 10)], $roles);
$refus = static fn (array $r, string $limite): bool => $r['status'] === 403 && $r['code'] === 'FORFAIT_LIMITE' && str_contains($r['raw'], '"limite":"' . $limite . '"');

section('4 · Chauffeurs et comptes bureau', static function () use ($banc, $essai, $refus): void {
    $e = $essai('Comptes');
    $chef = $banc->connexion($e['comptes']['chef']['email']);
    $creer = static fn (string $email, string $role): array => $banc->api('users.create', ['nom' => 'N', 'email' => $email, 'role' => $role], $chef);
    verifier('2e et 3e chauffeurs', $creer('c2@l.test', 'chauffeur')['status'] === 200 && $creer('c3@l.test', 'chauffeur')['status'] === 200);
    $compter = static fn (): int => (int) $banc->un('SELECT COUNT(*) FROM utilisateurs WHERE entreprise_id = ?', [$e['id']]);
    $avant = $compter();
    verifier('4e chauffeur refusé', $refus($creer('c4@l.test', 'chauffeur'), 'chauffeurs'));
    verifier('2e compte bureau', $creer('d1@l.test', 'dispatcher')['status'] === 200);
    verifier('3e compte bureau refusé', $refus($creer('d2@l.test', 'dispatcher'), 'comptes_bureau'));
    verifier('base inchangée par les refus', $compter() === $avant + 1);
    $id = (string) $banc->un("SELECT id FROM utilisateurs WHERE email = 'd1@l.test'");
    $r = $banc->api('users.update', ['id' => $id, 'nom' => 'N', 'email' => 'd1@l.test', 'role' => 'chauffeur'], $chef);
    verifier('changement de rôle au-delà refusé', $refus($r, 'chauffeurs'), $r['raw']);
});

section('4 · Tournées créées (30), sans remboursement', static function () use ($banc, $essai, $refus, $lieux, $typeTournee, $demain): void {
    $e = $essai('Tournées', ['tournees_creees' => 29]);
    $chef = $banc->connexion($e['comptes']['chef']['email']);
    $type = $typeTournee($e['id'], $lieux($e['id'], 2));
    $type2 = $typeTournee($e['id'], $lieux($e['id'], 2));
    $affecter = static fn (string $t, int $plus = 0): array => $banc->api('planning.assign', [
        'date' => date('Y-m-d', strtotime($demain . " +$plus days")), 'tourtype_id' => $t,
        'chauffeur_id' => $e['comptes']['c1']['id'], 'confirmer_conflit' => true], $chef);
    $r = $affecter($type);
    verifier('30e tournée acceptée', $r['status'] === 200 && (int) $banc->abonnement($e['id'])['tournees_creees'] === 30, $r['raw']);
    $compter = static fn (): int => (int) $banc->un('SELECT COUNT(*) FROM affectations WHERE entreprise_id = ?', [$e['id']]);
    verifier('31e refusée', $refus($affecter($type2, 1), 'tournees'));
    verifier('base inchangée', $compter() === 1 && (int) $banc->abonnement($e['id'])['tournees_creees'] === 30);
    $id = (string) $banc->un('SELECT id FROM affectations WHERE entreprise_id = ?', [$e['id']]);
    $banc->api('planning.unassign', ['affectation_id' => $id, 'id' => $id], $chef);
    verifier('tournée supprimée', $compter() === 0);
    verifier('supprimer ne rend pas le crédit', (int) $banc->abonnement($e['id'])['tournees_creees'] === 30 && $refus($affecter($type, 2), 'tournees'));
    $r = $banc->api('tourneelibre.creer', ['date' => $demain, 'chauffeur_id' => $e['comptes']['c1']['id'], 'point_ids' => $lieux($e['id'], 2),
        'heure_depart' => '06:00', 'depart_prevu' => '06:00', 'confirmer_conflit' => true], $chef);
    verifier('tournée libre refusée aussi', $refus($r, 'tournees'), $r['raw']);
});

section('4 · Arrêts (20) et points (200)', static function () use ($banc, $essai, $refus, $lieux, $typeTournee, $lieu, $demain): void {
    $e = $essai('Arrêts et points');
    $chef = $banc->connexion($e['comptes']['chef']['email']);
    $ids = $lieux($e['id'], 199);
    $r = $banc->api('tourneelibre.creer', ['date' => $demain, 'chauffeur_id' => $e['comptes']['c1']['id'], 'point_ids' => array_slice($ids, 0, 21),
        'heure_depart' => '06:00', 'depart_prevu' => '06:00', 'confirmer_conflit' => true], $chef);
    verifier('21 arrêts refusés', $refus($r, 'arrets'), $r['raw']);
    $long = $typeTournee($e['id'], array_slice($ids, 0, 21));
    $r = $banc->api('planning.assign', ['date' => $demain, 'tourtype_id' => $long, 'chauffeur_id' => $e['comptes']['c1']['id'], 'confirmer_conflit' => true], $chef);
    verifier('affectation d’une tournée type trop longue refusée', $refus($r, 'arrets'), $r['raw']);
    verifier('aucun crédit consommé par les refus', (int) $banc->abonnement($e['id'])['tournees_creees'] === 0);
    $r = $banc->api('places.save', ['place' => $lieu(500)], $chef);
    verifier('200e point accepté', $r['status'] === 200, $r['raw']);
    $r = $banc->api('places.save', ['place' => $lieu(501)], $chef);
    verifier('201e refusé', $refus($r, 'points'), $r['raw']);
    verifier('200 points en base', (int) $banc->un('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ?', [$e['id']]) === 200);
    $r = $banc->api('places.save', ['place' => ['id' => $ids[0]] + $lieu(2)], $chef);
    verifier('modifier un point reste possible', $r['status'] === 200, $r['raw']);
});

section('4 · Deux créations simultanées pour la dernière place', static function () use ($banc, $essai, $lieux, $lieu): void {
    $e = $essai('Concurrence', [], ['chef' => 'admin', 'bis' => 'dispatcher']);
    $lieux($e['id'], 199);
    $sessions = [$banc->connexion($e['comptes']['chef']['email']), $banc->connexion($e['comptes']['bis']['email'])];
    // Le serveur de test ne traite qu'une requête à la fois : second serveur pour une vraie concurrence.
    $second = testServerStart(8074, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $banc->config], (string) realpath(RACINE));
    testServerWait($second);
    foreach (range(1, 3) as $tour) {
        $banc->sql('DELETE FROM lieux WHERE entreprise_id = ? AND nom LIKE ?', [$e['id'], 'Point %']);
        $banc->pdo->beginTransaction();
        $banc->sql('SELECT * FROM abonnements WHERE entreprise_id = ? FOR UPDATE', [$e['id']]);
        $multi = curl_multi_init();
        $poignees = [];
        foreach ([$banc->port, 8074] as $i => $port) {
            $ch = curl_init("http://127.0.0.1:$port/api/?action=places.save");
            curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_PROXY => '', CURLOPT_TIMEOUT => 30,
                CURLOPT_POSTFIELDS => json_encode(['place' => $lieu($tour * 10 + $i)]),
                CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . $banc->port,
                    'Cookie: pl_session=' . $sessions[$i]['cookie'], 'X-CSRF-Token: ' . $sessions[$i]['csrf']]]);
            curl_multi_add_handle($multi, $ch);
            $poignees[] = $ch;
        }
        $depart = microtime(true);
        $libere = false;
        do {
            curl_multi_exec($multi, $actifs);
            curl_multi_select($multi, 0.05);
            if (!$libere && microtime(true) - $depart > 1.5) {
                $banc->pdo->commit(); // Les deux requêtes attendent le verrou : on les libère ensemble.
                $libere = true;
            }
        } while ($actifs);
        if (!$libere) {
            $banc->pdo->commit();
        }
        $codes = array_map(static fn ($ch) => curl_getinfo($ch, CURLINFO_RESPONSE_CODE), $poignees);
        sort($codes);
        verifier("essai $tour : une seule réussit", $codes === [200, 403], implode(',', $codes));
        verifier("essai $tour : 200 points, pas 201", (int) $banc->un('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ?', [$e['id']]) === 200);
    }
    testServerStop($second);
});

// ------------------------------------------------------------------ 5. Imports
section('5 · Import trop grand refusé en entier', static function () use ($banc, $essai, $refus, $lieux, $lieu): void {
    $e = $essai('Import');
    $chef = $banc->connexion($e['comptes']['chef']['email']);
    $lieux($e['id'], 165);
    $lignes = array_map(static fn (int $i): array => $lieu($i) + ['tournee' => 'Importée'], range(1000, 1079));
    $etat = static fn (): array => [(int) $banc->un('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ?', [$e['id']]),
        (int) $banc->un('SELECT COUNT(*) FROM tournees_types WHERE entreprise_id = ?', [$e['id']])];
    $avant = $etat();
    $r = $banc->api('places.import', ['lignes' => $lignes], $chef);
    verifier('places.import refusé', $refus($r, 'points') && str_contains($r['message'], 'ajoute 80 points. Il vous en reste 35.'), $r['raw']);
    verifier('rien écrit', $etat() === $avant);
    $places = array_map(static fn (int $i): array => ['id' => uuid()] + $lieu($i), range(2000, 2079));
    $r = $banc->api('migration.import_device', ['places' => $places, 'tourTypes' => [['id' => uuid(), 'name' => 'T', 'placeIds' => [$places[0]['id']]]], 'tours' => []], $chef);
    verifier('migration.import_device refusé', $refus($r, 'points'), $r['raw']);
    verifier('rien écrit', $etat() === $avant);
});

section('4 · Accords des messages de limite', static function () use ($banc, $essai, $lieux, $lieu): void {
    $e = $banc->entreprise('Accord', 'interne', [], ['chef' => 'admin', 'c1' => 'chauffeur', 'c2' => 'chauffeur', 'd' => 'dispatcher']);
    $message = static function (string $role, int $max) use ($banc, $e): string {
        try {
            Limites::verifierComptes($banc->pdo, $e['id'], ['forfait' => 'pro', 'chauffeurs_max' => $max], $role);
        } catch (LimiteDepassee $x) {
            return $x->getMessage();
        }

        return '';
    };
    verifier('« accepte 1 chauffeur. »', $message('chauffeur', 1) === 'Votre forfait accepte 1 chauffeur.', $message('chauffeur', 1));

    $plein = $essai('Accord import');
    $chef = $banc->connexion($plein['comptes']['chef']['email']);
    $lieux($plein['id'], 200);
    $r = $banc->api('places.import', ['lignes' => [$lieu(3000) + ['tournee' => 'Une']]], $chef);
    verifier('« ajoute 1 point. »', str_contains($r['message'], 'ajoute 1 point. Il vous en reste 0.'), $r['raw']);
});

// ------------------------------------------------------------------ 6. Lecture seule et désactivation
section('6 · Lecture seule et désactivation : le terrain passe, le reste est refusé', static function () use ($banc, $lieu): void {
    foreach (['lecture seule' => ['fin_le' => date('Y-m-d H:i:s', time() - 3600)],
        'désactivée' => ['desactive_le' => date('Y-m-d H:i:s'), 'desactive_motif' => 'usage']] as $nom => $abo) {
        $e = $banc->entreprise('X ' . $nom, 'essai', $abo + ['fin_le' => null], ['chef' => 'admin', 'c1' => 'chauffeur']);
        $sessions = ['chef' => $banc->connexion($e['comptes']['chef']['email']), 'c1' => $banc->connexion($e['comptes']['c1']['email'])];
        foreach (['tours.sync', 'tours.position', 'chargement.enregistrer', 'livraison.enregistrer', 'livraison.verrouiller', 'medias.upload'] as $action) {
            $qui = Roles::permis($action, 'chauffeur') ? 'c1' : 'chef';
            $r = $banc->api($action, [], $sessions[$qui]);
            verifier("$nom · $action accepté par la garde", $r['status'] !== 403 || !preg_match('/^(FORFAIT_|ENTREPRISE_)/', $r['code']), $r['status'] . ' ' . $r['code']);
        }
        $attendu = $nom === 'désactivée' ? 'ENTREPRISE_DESACTIVEE' : 'FORFAIT_LECTURE_SEULE';
        foreach (['places.save', 'places.import', 'planning.assign', 'tourtypes.save', 'users.create', 'reglages.save', 'optimize', 'summary'] as $action) {
            if (!Roles::declaree($action)) {
                continue;
            }
            $r = $banc->api($action, ['place' => $lieu(1)], $sessions['chef']);
            verifier("$nom · $action refusé", $r['status'] === 403 && $r['code'] === $attendu, $r['status'] . ' ' . $r['code']);
        }
        verifier("$nom · rien écrit", (int) $banc->un('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ?', [$e['id']]) === 0);
    }
});

// ------------------------------------------------------------------ 7. Interne
section('7 · Interne : aucune limite', static function () use ($banc, $societes, $lieux, $lieu, $demain): void {
    $e = $societes['interne'];
    $chef = $banc->connexion($e['comptes']['chef']['email']);
    $ids = $lieux($e['id'], 2100);
    verifier('2101e point', $banc->api('places.save', ['place' => $lieu(3000)], $chef)['status'] === 200);
    for ($i = 2; $i <= 6; $i++) {
        $ok = $banc->api('users.create', ['nom' => 'N', 'email' => "i$i@l.test", 'role' => 'chauffeur'], $chef)['status'] === 200;
    }
    verifier('plus de 3 chauffeurs', $ok);
    $r = $banc->api('tourneelibre.creer', ['date' => $demain, 'chauffeur_id' => $e['comptes']['c1']['id'], 'point_ids' => array_slice($ids, 0, 50),
        'heure_depart' => '06:00', 'depart_prevu' => '06:00', 'confirmer_conflit' => true], $chef);
    verifier('50 arrêts', $r['status'] === 200, $r['raw']);
});

// ------------------------------------------------------------------ M2
section('M2 · Une erreur SQL passagère n’ouvre pas l’accès illimité', static function () use ($banc): void {
    $e = $banc->entreprise('Panne', 'essai', ['fin_le' => date('Y-m-d H:i:s', time() - 60)]);
    $panne = static function (string $etat, int $code) use ($banc): PDO {
        $db = $banc->db;
        $pdo = new class(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306), $db['name']),
            (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]) extends PDO {
            public ?PDOException $panne = null;

            public function prepare(string $query, array $options = []): PDOStatement|false
            {
                if ($this->panne !== null) {
                    $erreur = $this->panne;
                    $this->panne = null; // Une seule fois : le repli réussirait ensuite.
                    throw $erreur;
                }

                return parent::prepare($query, $options);
            }
        };
        $erreur = new PDOException("SQLSTATE[$etat]: $code");
        $erreur->errorInfo = [$etat, $code, 'panne simulée'];
        $pdo->panne = $erreur;

        return $pdo;
    };
    $lever = static function (callable $travail): bool {
        try {
            $travail();

            return false;
        } catch (PDOException) {
            return true;
        }
    };
    verifier('ForfaitService::ligne : interblocage propagé', $lever(static fn () => (new ForfaitService($panne('40001', 1213)))->ligne($e['id'], true)));
    verifier('ForfaitService::ligne : table absente → interne', (new ForfaitService($panne('42S02', 1146)))->ligne($e['id'])['forfait'] === 'interne');
    verifier('findValide : interblocage propagé', $lever(static fn () => (new SessionsRepository($panne('40001', 1213), ''))->findValide(str_repeat('a', 64))));
    verifier('findValide : colonne absente → repli', (new SessionsRepository($panne('42S22', 1054), ''))->findValide(str_repeat('a', 64)) === null);
});

bilan();
