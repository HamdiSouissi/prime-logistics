<?php
declare(strict_types=1);

/**
 * Données et serveur pour les contrôles d'écran des forfaits (V1.7), base de TEST.
 * Écrit une ligne JSON (adresse, comptes) puis attend la fermeture de l'entrée standard.
 * Mot de passe de tous les comptes : MotDePasse-1234.
 */
require __DIR__ . '/forfaits-env.php';

use PrimeLogistics\Services\Factures\Facturation;

$banc = new Banc('forfaits-ui', 8067);
$dans = static fn (string $delai): string => date('Y-m-d H:i:s', strtotime($delai));
$equipe = ['chef' => 'admin', 'bureau' => 'dispatcher', 'route' => 'chauffeur'];

$essai = $banc->entreprise('Transports Essai', 'essai', ['debut_le' => $dans('-5 days'), 'fin_le' => $dans('+9 days')], $equipe);
$fini = $banc->entreprise('Essai Fini', 'essai', ['debut_le' => $dans('-20 days'), 'fin_le' => $dans('-6 days')], $equipe);
$coupee = $banc->entreprise('Livraisons Coupées', 'pro', ['mode' => 'manuel', 'chauffeurs_max' => 3, 'desactive_le' => $dans('-1 day'),
    'desactive_motif' => 'paiement', 'desactive_message' => 'Le prélèvement de ce mois a été refusé.'], $equipe);
$interne = $banc->entreprise('Maison Interne', 'interne', [], $equipe);
$payante = $banc->entreprise('Épicerie Évêché', 'pro', ['mode' => 'stripe', 'chauffeurs_max' => 3, 'periodicite' => 'mensuel',
    'stripe_statut' => 'active', 'moyen_paiement' => 'Carte Visa, 4242', 'fin_le' => $dans('+20 days')], $equipe);
$banc->changer($payante['id'], ['stripe_client' => 'cus_ui', 'stripe_abonnement' => 'sub_ui']);
$banc->sql("UPDATE entreprises SET adresse_siege = '12 rue de l’Église, 69001 Lyon', siren = '732829320' WHERE id = ?", [$payante['id']]);
$hamdi = $banc->entreprise('Prime Logistics', 'interne', [], ['patron' => 'admin']);
$banc->sql('UPDATE utilisateurs SET proprietaire = 1 WHERE id = ?', [$hamdi['comptes']['patron']['id']]);

// Une facture payée et son avoir, produits par le code de production avec un faux Stripe.
$faux = new FauxStripe();
$facturation = new Facturation($banc->pdo, $banc->stripe($faux));
$facturation->depuisStripe($faux->facture('cus_ui', 'sub_ui', 'paid', ['payments' => ['data' => [['payment' => ['payment_intent' => ['id' => 'pi_ui', 'status' => 'succeeded']]]]]]));
$faux->paiements['pi_ui'] = array_key_first($faux->factures);
$facturation->remboursement('pi_ui', 6600);

// Compte en pause : le chauffeur de l’essai terminé a une tournée prévue aujourd’hui.
$tt = uuid();
$banc->sql('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)', [$tt, $fini['id'], 'Lyon Centre']);
foreach (['Boulangerie Martin', 'Épicerie du Parc', 'Fromagerie Durand'] as $i => $nom) {
    $l = uuid();
    $banc->sql('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$l, $fini['id'], $nom, (12 + $i) . ' rue de la Gare, 69002 Lyon', 45.750 + $i / 200, 4.830 + $i / 300, 'magasin']);
    $banc->sql('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)', [$tt, $l, $i]);
}
$banc->sql('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)',
    [uuid(), $fini['id'], date('Y-m-d'), $tt, $fini['comptes']['route']['id'], '08:00:00']);
$banc->sql("UPDATE entreprises SET depot_label = ?, depot_lat = ?, depot_lng = ? WHERE id = ?", ['Dépôt Gerland', 45.727, 4.834, $fini['id']]);

$banc->demarrer();
echo json_encode([
    'url' => 'http://127.0.0.1:8067/',
    'essai' => $essai, 'fini' => $fini, 'coupee' => $coupee, 'interne' => $interne, 'payante' => $payante, 'hamdi' => $hamdi,
    'factures' => $banc->sql('SELECT id, numero, type FROM factures ORDER BY type'),
]) . PHP_EOL;
fflush(STDOUT);
fgets(STDIN);
exit(0);
