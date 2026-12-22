<?php
declare(strict_types=1);

/** Tâche quotidienne (V1.7, lot 8) : pas de double envoi, simulation par défaut, suppression sûre. */
require __DIR__ . '/support/forfaits-env.php';

// Stripe sans clé : le rapprochement est ignoré, aucun appel ne peut partir.
$banc = new Banc('forfaits-quotidien', 0, ['stripe' => ['cle_secrete' => '', 'secret_webhook' => '']]);

function passer(Banc $banc, bool $supprimer = false): string
{
    $env = getenv() + ['PRIME_LOGISTICS_CONFIG' => $banc->config];
    $env['PRIME_LOGISTICS_CONFIG'] = $banc->config;
    $env['https_proxy'] = $env['http_proxy'] = 'http://127.0.0.1:9';
    $p = proc_open(array_merge([PHP_BINARY, 'scripts/forfaits-quotidien.php'], $supprimer ? ['--supprimer'] : []),
        [1 => ['pipe', 'w'], 2 => ['redirect', 1]], $tubes, (string) realpath(RACINE), $env);
    $sortie = (string) stream_get_contents($tubes[1]);
    proc_close($p);

    return $sortie;
}

$dans = static fn (string $delai): string => date('Y-m-d H:i:s', strtotime($delai));
$medias = RACINE . '/storage/medias';

/** Entreprise avec un point, une tournée, une livraison et une photo sur disque. */
function remplir(Banc $banc, string $id, string $medias): string
{
    [$lieu, $tournee, $arret, $protocole, $livraison] = [uuid(), uuid(), uuid(), uuid(), uuid()];
    $banc->sql('INSERT INTO lieux (id, entreprise_id, nom, lat, lng) VALUES (?, ?, ?, 48.85, 2.35)', [$lieu, $id, 'Point']);
    $banc->sql('INSERT INTO tournees (id, entreprise_id, date) VALUES (?, ?, CURDATE())', [$tournee, $id]);
    $banc->sql('INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position) VALUES (?, ?, ?, ?, 1)', [$arret, $id, $tournee, $lieu]);
    $banc->sql("INSERT INTO protocoles (id, entreprise_id, code, nom, version, definition) VALUES (?, ?, 'test', 'Test', 1, '{}')", [$protocole, $id]);
    $banc->sql("INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, etape_courante, etapes_validees, ouverte_le) VALUES (?, ?, ?, ?, 1, 'A', '[]', NOW())",
        [$livraison, $id, $arret, $protocole]);
    $relatif = 'test-quotidien/' . $id . '.jpg';
    @mkdir($medias . '/test-quotidien', 0775, true);
    file_put_contents($medias . '/' . $relatif, 'photo');
    $banc->sql("INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, pris_le) VALUES (?, ?, ?, 'A', 'photo', 'photo', ?, NOW())",
        [uuid(), $id, $livraison, $relatif]);

    return $medias . '/' . $relatif;
}

$existe = static fn (string $id): bool => (int) $banc->un('SELECT COUNT(*) FROM entreprises WHERE id = ?', [$id]) === 1;
$abandon = ['debut_le' => $dans('-45 days'), 'fin_le' => $dans('-31 days'), 'rappel_fin_le' => $dans('-31 days'), 'rappel_suppression_le' => $dans('-7 days')];

section('Rappels sans double envoi', function () use ($banc, $dans): void {
    $banc->entreprise('J10', 'essai', ['debut_le' => $dans('-10 days'), 'fin_le' => $dans('+95 hours')]);
    $banc->entreprise('J13', 'essai', ['debut_le' => $dans('-13 days'), 'fin_le' => $dans('+23 hours')]);
    $banc->entreprise('Finie', 'essai', ['debut_le' => $dans('-15 days'), 'fin_le' => $dans('-1 day')]);
    $banc->entreprise('Offert', 'pro', ['mode' => 'offert', 'fin_le' => $dans('+2 days')]);
    $banc->entreprise('Manuel', 'pro', ['mode' => 'manuel', 'fin_le' => $dans('+14 days')]);
    $marque = $banc->marque();
    passer($banc);
    $sujets = array_column($banc->mails($marque), 'sujet');
    sort($sujets);
    $attendus = ['Votre essai se termine bientôt', 'Votre essai se termine demain', 'Votre essai est terminé',
        'Votre forfait se termine dans 3 jours', 'Votre forfait se termine dans 15 jours'];
    sort($attendus);
    verifier('cinq rappels, un par situation', $sujets === $attendus, implode(' | ', $sujets));
    $marque = $banc->marque();
    passer($banc);
    verifier('second passage le même jour : aucun envoi', $banc->mails($marque) === []);
});

section('Suppression des essais abandonnés', function () use ($banc, $dans, $medias, $abandon, $existe): void {
    $abandonnee = $banc->entreprise('Abandon', 'essai', $abandon);
    $photo = remplir($banc, $abandonnee['id'], $medias);

    $protegees = [
        'interne' => $banc->entreprise('Interne', 'interne', ['fin_le' => $dans('-60 days'), 'rappel_suppression_le' => $dans('-7 days')]),
        'offert' => $banc->entreprise('Offert ancien', 'pro', ['mode' => 'offert'] + $abandon),
        'payante' => $banc->entreprise('Payante', 'pro', ['mode' => 'stripe', 'stripe_abonnement' => 'sub_a'] + $abandon),
        'essai avec abonnement Stripe' => $banc->entreprise('Essai Stripe', 'essai', ['stripe_abonnement' => 'sub_b'] + $abandon),
        'ancienne cliente' => $banc->entreprise('Ancienne', 'essai', $abandon),
        'désactivée' => $banc->entreprise('Desactivee', 'essai', ['desactive_le' => $dans('-10 days'), 'desactive_motif' => 'autre'] + $abandon),
        'du propriétaire' => $banc->entreprise('Proprietaire', 'essai', $abandon),
    ];
    $banc->sql('UPDATE utilisateurs SET proprietaire = 1 WHERE entreprise_id = ?', [$protegees['du propriétaire']['id']]);
    $banc->sql("INSERT INTO factures (id, entreprise_id, numero, emise_le, total_ht, tva_taux, total_tva, total_ttc, statut, donnees, envoyee_le) VALUES (?, ?, 'PL-2026-0001', NOW(), 100, 20, 20, 120, 'payee', '{}', NOW())",
        [uuid(), $protegees['ancienne cliente']['id']]);
    $photos = [];
    foreach ($protegees as $cle => $e) {
        $photos[$cle] = remplir($banc, $e['id'], $medias);
    }
    $sansRappel = $banc->entreprise('Sans rappel', 'essai', ['debut_le' => $dans('-40 days'), 'fin_le' => $dans('-31 days')]);

    $sortie = passer($banc);
    verifier('simulation par défaut : rien n’est supprimé', $existe($abandonnee['id']) && is_file($photo) && str_contains($sortie, 'Simulation'), $sortie);

    $sortie = passer($banc, true);
    verifier('--supprimer : l’essai abandonné avec livraisons est supprimé', !$existe($abandonnee['id']), $sortie);
    verifier('sa photo est effacée', !is_file($photo));
    foreach (['lieux', 'tournees', 'arrets', 'livraisons', 'medias', 'utilisateurs', 'abonnements'] as $table) {
        verifier("plus rien dans $table", (int) $banc->un("SELECT COUNT(*) FROM $table WHERE entreprise_id = ?", [$abandonnee['id']]) === 0);
    }
    foreach ($protegees as $cle => $e) {
        verifier("jamais supprimée : $cle, photo et livraison intactes", $existe($e['id']) && is_file($photos[$cle])
            && (int) $banc->un('SELECT COUNT(*) FROM livraisons WHERE entreprise_id = ?', [$e['id']]) === 1, $sortie);
    }
    verifier('sans rappel envoyé depuis 6 jours : gardée', $existe($sansRappel['id']));
});

section('Cinq suppressions au plus par passage', function () use ($banc, $abandon, $existe): void {
    $ids = [];
    for ($i = 1; $i <= 7; $i++) {
        $ids[] = $banc->entreprise('Lot ' . $i, 'essai', $abandon)['id'];
    }
    passer($banc, true);
    verifier('deux des sept restent', count(array_filter($ids, $existe)) === 2);
});

foreach (glob($medias . '/test-quotidien/*') ?: [] as $f) {
    @unlink($f);
}
@rmdir($medias . '/test-quotidien');
bilan();
