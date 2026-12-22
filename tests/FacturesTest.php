<?php
declare(strict_types=1);

/**
 * V1.7 — Factures : une par paiement, numéros continus, montants de Stripe, état (M4), avoirs,
 * copie figée, conservation, cloisonnement, PDF.
 *
 * Base `prime_logistics_test`, serveur HTTP de test sur le port 8063.
 * Exécution : php tests/FacturesTest.php          (--processus : interne, créations simultanées)
 */
require __DIR__ . '/support/forfaits-env.php';

use PrimeLogistics\Config;
use PrimeLogistics\Services\Factures\FacturePdf;
use PrimeLogistics\Services\Factures\Facturation;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Services\Stripe\StripeClient;
use PrimeLogistics\Support\Database;

// Processus fils : crée les factures passées en JSON, en concurrence avec les autres.
if (($argv[1] ?? '') === '--processus') {
    Config::load($argv[2]);
    $faux = new FauxStripe();
    $faux->factures = json_decode((string) file_get_contents($argv[3]), true);
    $pdo = Database::get(Config::all());
    $service = new Facturation($pdo, new AbonnementStripe($pdo, new StripeClient((array) Config::get('stripe'), false, $faux)));
    while (microtime(true) < (float) $argv[4]) {
        usleep(1000);
    }
    foreach (array_keys($faux->factures) as $id) {
        $service->depuisStripe($id);
    }
    exit(0);
}

$banc = new Banc('factures-v17', 8063);
$faux = new FauxStripe();
$facturation = new Facturation($banc->pdo, $banc->stripe($faux));
$nouveau = static function (string $nom) use ($banc): array {
    $e = $banc->entreprise($nom, 'pro', ['mode' => 'stripe', 'chauffeurs_max' => 3], ['chef' => 'admin']);
    $client = 'cus_' . bin2hex(random_bytes(6));
    $banc->changer($e['id'], ['stripe_client' => $client]);
    $banc->sql("UPDATE entreprises SET adresse_siege = '12 rue de l’Église, 69001 Lyon', siren = '732829320' WHERE id = ?", [$e['id']]);

    return $e + ['client' => $client];
};
$a = $nouveau('Épicerie Évêché');
$b = $nouveau('Autre');
$ligne = static fn (string $stripeId): array => $banc->sql('SELECT * FROM factures WHERE stripe_facture = ?', [$stripeId])[0] ?? [];
$annee = date('Y');

section('Capital : un seul symbole euro', static function (): void {
    foreach (['1 000', '1 000 €', '1000 EUR'] as $saisi) {
        $texte = \PrimeLogistics\Services\Factures\FacturePdf::capital($saisi);
        verifier("capital saisi « $saisi »", substr_count($texte, '€') === 1 && !str_contains($texte, 'EUR'), $texte);
    }
});

section('Une facture par paiement', static function () use ($banc, $faux, $facturation, $a, $ligne, $annee): void {
    $f = $faux->facture($a['client'], 'sub_x');
    $facturation->depuisStripe($f);
    $facturation->depuisStripe($f);
    verifier('une seule ligne pour une facture Stripe', (int) $banc->un('SELECT COUNT(*) FROM factures') === 1);
    $l = $ligne($f);
    verifier('numéro PL-année-0001', $l['numero'] === "PL-$annee-0001", $l['numero']);
    verifier('montants de Stripe', (int) $l['total_ht'] === 16500 && (int) $l['total_tva'] === 3300 && (int) $l['total_ttc'] === 19800);
});

section('HT + TVA différent du TTC : non émise, alerte', static function () use ($banc, $faux, $facturation, $a, $ligne): void {
    $f = $faux->facture($a['client'], 'sub_x', 'paid', ['total' => 19801]);
    $avant = $banc->marque();
    $facturation->depuisStripe($f);
    verifier('non émise', $ligne($f) === []);
    verifier('Hamdi est prévenu', array_column($banc->mails($avant), 'a') === ['alerte@example.test']);
});

section('Remise et prorata', static function () use ($faux, $facturation, $a, $ligne): void {
    $f = $faux->facture($a['client'], 'sub_x', 'paid', ['total' => 4800, 'total_excluding_tax' => 4000, 'total_taxes' => [['amount' => 800]],
        'total_discount_amounts' => [['amount' => 1000]],
        'lines' => ['has_more' => false, 'data' => [
            ['amount' => -1200, 'quantity' => 1, 'description' => 'Temps non utilisé', 'period' => ['start' => time(), 'end' => time() + 86400]],
            ['amount' => 6200, 'quantity' => 1, 'description' => 'Temps restant', 'period' => ['start' => time(), 'end' => time() + 86400]],
        ]]]);
    $facturation->depuisStripe($f);
    $lignes = json_decode((string) $ligne($f)['donnees'], true)['lignes'];
    verifier('lignes reprises, remise à part', array_column($lignes, 'total') === [-1200, 6200, -1000], json_encode(array_column($lignes, 'total')));
});

section('M4 · l’état vient de Stripe, pas du type d’événement', static function () use ($faux, $facturation, $a, $ligne): void {
    $intention = static fn (string $statut): array => ['data' => [['status' => 'open', 'payment' => ['type' => 'payment_intent', 'payment_intent' => ['id' => 'pi_1', 'status' => $statut]]]]];
    $f = $faux->facture($a['client'], 'sub_x', 'open', ['attempted' => true, 'payments' => $intention('requires_payment_method')]);
    $facturation->depuisStripe($f);
    verifier('paiement refusé : échec, même lu par invoice.finalized', ($ligne($f)['statut'] ?? '') === 'echec', (string) ($ligne($f)['statut'] ?? ''));
    $facturation->depuisStripe($f);
    verifier('un événement tardif ne repasse pas en cours', $ligne($f)['statut'] === 'echec');
    $faux->factures[$f]['payments'] = $intention('processing');
    $facturation->depuisStripe($f);
    verifier('nouveau prélèvement en cours', $ligne($f)['statut'] === 'en_cours');
    $faux->factures[$f]['status'] = 'paid';
    $faux->factures[$f]['status_transitions'] = ['paid_at' => time()];
    $facturation->depuisStripe($f);
    verifier('payée', $ligne($f)['statut'] === 'payee' && $ligne($f)['payee_le'] !== null);
    $g = $faux->facture($a['client'], 'sub_x', 'open', ['attempted' => true, 'payments' => $intention('processing')]);
    $facturation->depuisStripe($g);
    verifier('SEPA tenté mais en cours : « en cours »', $ligne($g)['statut'] === 'en_cours');
    $faux->factures[$g]['status'] = 'void';
    $facturation->depuisStripe($g);
    verifier('facture annulée chez Stripe', $ligne($g)['statut'] === 'annulee', $ligne($g)['statut']);
});

section('Numéros continus avec créations simultanées', static function () use ($banc, $faux, $a, $b): void {
    $processus = [];
    $depart = microtime(true) + 2.5;
    for ($i = 0; $i < 4; $i++) {
        $lot = [];
        for ($j = 0; $j < 5; $j++) {
            $id = $faux->facture(($j % 2 ? $a : $b)['client'], 'sub_x');
            $lot[$id] = $faux->factures[$id];
        }
        $fichier = tempnam(sys_get_temp_dir(), 'fac');
        file_put_contents($fichier, json_encode($lot));
        $p = proc_open([PHP_BINARY, __FILE__, '--processus', $banc->config, $fichier, (string) $depart], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $tuyaux);
        $processus[] = [$p, $tuyaux, $fichier];
    }
    foreach ($processus as [$p, $tuyaux, $fichier]) {
        $sortie = stream_get_contents($tuyaux[1]) . stream_get_contents($tuyaux[2]);
        verifier('processus terminé', proc_close($p) === 0, mb_substr($sortie, 0, 300));
        unlink($fichier);
    }
    $numeros = array_map(static fn (array $r): int => (int) substr($r['numero'], -4), $banc->sql("SELECT numero FROM factures WHERE type = 'facture' ORDER BY numero"));
    verifier('suite sans trou ni doublon', $numeros === range(1, count($numeros)) && count($numeros) >= 24, implode(',', $numeros));
});

section('Remboursement partiel puis total', static function () use ($banc, $faux, $facturation, $a, $ligne, $annee): void {
    $f = $faux->facture($a['client'], 'sub_x');
    $facturation->depuisStripe($f);
    $faux->paiements['pi_remb'] = $f;
    $origine = $ligne($f);
    $facturation->remboursement('pi_remb', 6000);
    $facturation->remboursement('pi_remb', 6000);
    $avoirs = static fn (): array => $banc->sql("SELECT * FROM factures WHERE facture_origine_id = ? ORDER BY numero", [$origine['id']]);
    verifier('partiel : un seul avoir de 60 €', count($avoirs()) === 1 && (int) $avoirs()[0]['total_ttc'] === 6000);
    verifier('numéro PL-AV', $avoirs()[0]['numero'] === "PL-AV-$annee-0001", $avoirs()[0]['numero']);
    $facturation->remboursement('pi_remb', 19800);
    verifier('total : second avoir du reste', count($avoirs()) === 2 && (int) $avoirs()[1]['total_ttc'] === 13800);
    verifier('HT + TVA = TTC sur les avoirs', (int) $avoirs()[1]['total_ht'] + (int) $avoirs()[1]['total_tva'] === 13800);
    // V1.7 : un avoir ne porte ni escompte, ni pénalités, ni indemnité ; la facture les garde.
    $texte = static function (array $piece): string {
        preg_match_all('/stream\r?\n(.*?)endstream/s', FacturePdf::generer($piece), $flux);

        return implode('', array_map(static fn (string $s): string => (string) (@gzuncompress(rtrim($s, "\r\n")) ?: $s), $flux[1]));
    };
    $avoir = $texte($avoirs()[0]);
    verifier('PDF avoir : sans escompte, pénalités ni indemnité', !str_contains($avoir, 'escompte') && !str_contains($avoir, 'nalit') && !str_contains($avoir, 'indemnit'));
    verifier('PDF avoir : référence, TVA ou conditions', str_contains($avoir, 'Avoir sur la facture ' . $origine['numero']) && str_contains($avoir, 'Conditions g'));
    $facture = $texte($ligne($f));
    verifier('PDF facture : mentions inchangées', str_contains($facture, 'escompte') && str_contains($facture, 'nalit') && str_contains($facture, 'indemnit'));
    verifier('facture d’origine intacte', $ligne($f)['numero'] === $origine['numero'] && (int) $ligne($f)['total_ttc'] === 19800);
});

section('Copie figée, PDF, cloisonnement, conservation', static function () use ($banc, $a, $b): void {
    $f = $banc->sql("SELECT * FROM factures WHERE entreprise_id = ? AND type = 'facture' ORDER BY numero LIMIT 1", [$a['id']])[0];
    $banc->sql("UPDATE entreprises SET nom = 'Nom changé' WHERE id = ?", [$a['id']]);
    $apres = $banc->sql('SELECT * FROM factures WHERE id = ?', [$f['id']])[0];
    verifier('facture inchangée après modification de l’entreprise', $apres['donnees'] === $f['donnees'] && str_contains($f['donnees'], 'Évêché'));
    $pdf = FacturePdf::generer($f);
    verifier('PDF valide', str_starts_with($pdf, '%PDF-') && str_contains($pdf, '%%EOF') && strlen($pdf) > 1500);
    // Texte décompressé, en Windows-1252 : les accents et « € » doivent être là.
    preg_match_all('/stream\r?\n(.*?)endstream/s', $pdf, $flux);
    $texte = implode('', array_map(static fn (string $s): string => (string) (@gzuncompress(rtrim($s, "\r\n")) ?: $s), $flux[1]));
    verifier('PDF : « € » et accents', str_contains($texte, "\x80") && str_contains($texte, "\xC9v\xEAch\xE9"));
    $banc->demarrer();
    $chefA = $banc->connexion($a['comptes']['chef']['email']);
    $chefB = $banc->connexion($b['comptes']['chef']['email']);
    $lire = static fn (array $s): array => $banc->http('/api/?action=facture.pdf&id=' . $f['id'], '', ['Cookie: pl_session=' . $s['cookie'], 'Sec-Fetch-Site: same-origin'], 'GET');
    $sien = $lire($chefA);
    verifier('son PDF : 200', $sien['status'] === 200 && str_starts_with($sien['raw'], '%PDF-'), $sien['status'] . ' ' . mb_substr($sien['raw'], 0, 100));
    verifier('facture d’une autre entreprise refusée', $lire($chefB)['status'] === 404);
    $liste = $banc->api('facture.liste', [], $chefB);
    verifier('liste de B sans les factures de A', !str_contains($liste['raw'], $f['numero']));
    $banc->sql('DELETE FROM entreprises WHERE id = ?', [$a['id']]);
    verifier('conservée après suppression de l’entreprise', (string) $banc->un('SELECT numero FROM factures WHERE id = ?', [$f['id']]) === $f['numero']);
});

bilan();
