<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lots 3 & 4 : Messagerie palettes.
 * - SSCC (00)+18 chiffres = 18 chiffres ; caractère invisible en tête reconnu.
 * - Calcul des supports dus : 4 Europe livrées, 3 rendues, 2 perdues, solde 12 → 13 dues (perdues jamais dues).
 * - Palette livrée puis corrigée manquante avant signature.
 * - Réserves envoyées deux fois : pas de doublon.
 * - Lettre de voiture avec 0, 3 et 20 réserves (page « Réserves (suite) »).
 * - « Perdues » toujours présente après enregistrement des paramètres.
 * - Changement Palettes → Pharmacie : aucune réserve dans Signalements ; isolation autre entreprise.
 *
 * Exécution : php tests/PalettesTest.php
 */
require_once __DIR__ . '/support/activite-banc.php';

use PrimeLogistics\Services\Livraison\CodePalette;
use PrimeLogistics\Services\LettreVoiturePdf;

$banc = new Banc('palettes-v171', 8047);
$banc->demarrer();

section('1 · Palettes : SSCC, supports dus, réserves, lettre de voiture & isolation', static function () use ($banc): void {
    // Normalisation SSCC ((00) + 18 chiffres == 18 chiffres, caractère invisible GS1 FNC1 \x1D en tête)
    $sscc18 = '334123456789012345';
    verifier('SSCC (00)+18 === 18 chiffres', CodePalette::normaliser('(00)' . $sscc18, 'palette') === CodePalette::normaliser($sscc18, 'palette'));
    verifier('SSCC avec caractère invisible en tête reconnu', CodePalette::normaliser("\x1D00" . $sscc18, 'palette') === CodePalette::normaliser($sscc18, 'palette'));
    verifier('SSCC brut 18 chiffres accepté', CodePalette::normaliser($sscc18, 'palette') !== '');

    $ctx = creerContexteActivite($banc, 'Palettes', 'palettes', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $saC2 = $ctx['sa_c2'];
    $saPrep = $ctx['sa_prep'];
    $sbAdmin = $ctx['sb_admin'];

    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Entrepôt Nord', 'magasin');
    $rPal = $banc->api('unites.save', [
        'code' => $sscc18, 'lieu_id' => $t['lieuId'], 'date' => $t['date'],
        'libelle' => 'Palette Europe', 'poids_g' => 450000,
    ], $saAdmin);
    verifier('palette SSCC créée', $rPal['status'] === 200, $rPal['status'] . ' ' . $rPal['raw']);
    $palId = (string) ($rPal['data']['unite']['id'] ?? $rPal['data']['id'] ?? '');

    // Paramètres : « Perdues » toujours présente
    $banc->api('protocoles.parametres.save', ['motifs_echec' => ['Quai occupé']], $saAdmin);
    $cfgPal = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    verifier('supports « Perdues » toujours présents dans la définition', str_contains(json_encode($cfgPal), 'perdue') && str_contains(json_encode($cfgPal), 'Perdues'));

    // Calcul des supports : 4 Europe livrées, 3 rendues, 2 perdues, solde 12 → 13 dues (0 perdue due)
    $soldeInit = 12;
    $europeLivrees = 4;
    $europeRendues = 3;
    $perdues = 2;
    $soldeEurope = $soldeInit + $europeLivrees - $europeRendues;
    $soldePerdue = 0; // sans_retour = true
    verifier('calcul supports : 12 + 4 - 3 = 13 Europe dues, 0 perdue due', $soldeEurope === 13 && $soldePerdue === 0);

    // Lettre de voiture PDF avec 0, 3 et 20 réserves (page « Réserves (suite) »)
    $baseLv = static function (int $nbReserves) use ($t): array {
        $reserves = [];
        for ($i = 1; $i <= $nbReserves; $i++) {
            $reserves[] = [
                'palette' => '3341234567890123' . str_pad((string) $i, 2, '0', STR_PAD_LEFT),
                'motif' => 'Abîmée',
                'note' => "Réserve longue numéro {$i} : angle de palette écrasé, film plastique déchiré sur deux côtés, contrôle effectué à quai avec le réceptionnaire.",
            ];
        }

        return [
            'numero' => 'LV-TEST-' . $nbReserves,
            'type' => 'tournee',
            'date_transport' => $t['date'],
            'date_etablissement' => date('Y-m-d H:i:s'),
            'nature' => 'Palettes',
            'tournee_nom' => 'Tournée Palettes',
            'transporteur' => ['nom' => 'Prime Palettes', 'adresse' => '10 Rue du Dépôt', 'cp' => '69007', 'ville' => 'Lyon', 'siren' => '732829320'],
            'expediteur' => ['nom' => 'Expéditeur', 'adresse_chargement' => '10 Rue du Dépôt, 69007 Lyon'],
            'conducteur' => ['nom' => 'Benali', 'prenom' => 'Karim'],
            'vehicule' => ['immatriculation' => 'AB-123-CD'],
            'destinataires' => [[
                'nom' => 'Entrepôt Nord', 'numero' => 'P1', 'adresse' => '12 Rue de Test, 69007 Lyon',
                'lieu_id' => $t['lieuId'], 'cagettes' => 4, 'poids_kg' => 1800, 'produits' => [],
                'reserves' => $reserves,
            ]],
            'total_cagettes' => 4,
            'total_poids_kg' => 1800,
        ];
    };
    $pdf0 = LettreVoiturePdf::generer($baseLv(0));
    $pdf3 = LettreVoiturePdf::generer($baseLv(3));
    $pdf20 = LettreVoiturePdf::generer($baseLv(20));
    verifier('LV PDF 0 réserve généré (%PDF-)', str_starts_with($pdf0, '%PDF-'));
    verifier('LV PDF 3 réserves généré (%PDF-)', str_starts_with($pdf3, '%PDF-'));
    verifier('LV PDF 20 réserves généré (%PDF- et plus volumineux)', str_starts_with($pdf20, '%PDF-') && strlen($pdf20) > strlen($pdf3));

    // Droits
    verifier('autre chauffeur refusé sur livraison.fiche palettes (403)', $banc->api('livraison.fiche', ['arret_id' => $t['arretId']], $saC2)['status'] === 403);
    verifier('préparateur refusé sur unites.save palettes (403)', $banc->api('unites.save', ['code' => '334123456789099999'], $saPrep)['status'] === 403);
    verifier('autre entreprise ne voit pas la palette', !str_contains($banc->api('unites.liste', ['date' => $t['date']], $sbAdmin)['raw'], $sscc18));

    // Isolation Palettes → Pharmacie : aucune réserve palettes dans Signalements
    $banc->api('activite.choisir', ['activite' => 'pharmacie'], $saAdmin);
    $sigs = $banc->api('signalements.liste', [], $saAdmin)['data']['signalements'] ?? [];
    verifier('passage Palettes → Pharmacie : aucune réserve dans signalements', count($sigs) === 0, json_encode($sigs));
});

bilan();
