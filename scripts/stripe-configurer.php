<?php
declare(strict_types=1);

/**
 * Crée chez Stripe les produits, les prix, le taux de TVA et le coupon fondateur. Relançable.
 * Usage : php scripts/stripe-configurer.php
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Services\Stripe\StripeClient;

$stripe = StripeClient::depuisConfig();
if ($stripe->refus() !== null) {
    fwrite(STDERR, $stripe->refus() . "\n");
    exit(1);
}
$tva = (float) (Config::get('facturation', [])['tva_taux'] ?? 20);

echo 'Mode : ' . ($stripe->modeTest() ? 'TEST' : 'RÉEL') . "\nÀ créer s'ils manquent :\n";
foreach (CatalogueForfaits::PAYANTS as $forfait) {
    foreach (CatalogueForfaits::PERIODICITES as $periodicite) {
        printf("  prix %-24s %8.2f € HT par chauffeur\n", AbonnementStripe::cle($forfait, $periodicite), CatalogueForfaits::prix($forfait, $periodicite) / 100);
    }
}
printf("  taux de TVA %s %%, coupon fondateur -%d %% pendant %d mois\n", $tva, CatalogueForfaits::REMISE_FONDATEUR_PCT, CatalogueForfaits::REMISE_FONDATEUR_MOIS);
if (!$stripe->modeTest()) {
    echo 'Mode réel. Tapez OUI pour continuer : ';
    if (trim((string) fgets(STDIN)) !== 'OUI') {
        exit("Abandon.\n");
    }
}

$produits = [];
foreach ($stripe->get('/v1/products', ['limit' => 100])['data'] as $produit) {
    if (!empty($produit['metadata']['pl_forfait'])) {
        $produits[$produit['metadata']['pl_forfait']] = $produit['id'];
    }
}
foreach (CatalogueForfaits::PAYANTS as $forfait) {
    $produits[$forfait] ??= $stripe->post('/v1/products', [
        'name' => 'Prime Logistics, forfait ' . CatalogueForfaits::nom($forfait),
        'metadata' => ['pl_forfait' => $forfait],
    ])['id'];
    foreach (CatalogueForfaits::PERIODICITES as $periodicite) {
        $cle = AbonnementStripe::cle($forfait, $periodicite);
        if (($stripe->get('/v1/prices', ['lookup_keys' => [$cle]])['data'] ?? []) !== []) {
            echo "Prix $cle : déjà présent.\n";
            continue;
        }
        $stripe->post('/v1/prices', [
            'product' => $produits[$forfait],
            'currency' => 'eur',
            'unit_amount' => CatalogueForfaits::prix($forfait, $periodicite),
            'tax_behavior' => 'exclusive',
            'recurring' => ['interval' => $periodicite === 'annuel' ? 'year' : 'month'],
            'lookup_key' => $cle,
        ]);
        echo "Prix $cle : créé.\n";
    }
}

$taux = null;
foreach ($stripe->get('/v1/tax_rates', ['active' => 'true', 'limit' => 100])['data'] as $candidat) {
    if ((float) $candidat['percentage'] === $tva && $candidat['inclusive'] === false && !empty($candidat['metadata']['pl'])) {
        $taux = $candidat['id'];
    }
}
if ($tva > 0) {
    $taux ??= $stripe->post('/v1/tax_rates', [
        'display_name' => 'TVA',
        'percentage' => (string) $tva,
        'inclusive' => 'false',
        'country' => 'FR',
        'metadata' => ['pl' => '1'],
    ])['id'];
}

$coupons = array_column($stripe->get('/v1/coupons', ['limit' => 100])['data'], 'id');
if (!in_array('pl_fondateur', $coupons, true)) {
    $stripe->post('/v1/coupons', [
        'id' => 'pl_fondateur',
        'name' => 'Remise fondateur',
        'percent_off' => CatalogueForfaits::REMISE_FONDATEUR_PCT,
        'duration' => 'repeating',
        'duration_in_months' => CatalogueForfaits::REMISE_FONDATEUR_MOIS,
    ]);
    echo "Coupon fondateur créé.\n";
}

echo "\nTerminé." . ($taux !== null ? " Reportez dans config/config.php : stripe.taux_tva_id = $taux" : '') . "\n";
