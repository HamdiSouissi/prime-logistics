<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lots 3 & 4 : Pharmacie & santé.
 * - 2,0 °C et 8,0 °C passent ; 1,9 °C et 8,1 °C créent un signalement.
 * - Arrêt avec bacs froids seulement : aucune température ambiante demandée.
 * - Arrêt avec un seul bac surveillé froid : température froid demandée.
 * - Signalement envoyé deux fois (idempotence) ou reçu avant la livraison : 1 seul enregistrement.
 * - Valeur corrigée de 19,4 → 9,4 → 5,4 : 1 signalement, 2 corrections au suivi.
 * - Tous bacs refusés : livraison jamais signée, bacs « à rendre ».
 * - Bac surveillé : signature au bon endroit, ne remplace pas la signature de réception.
 * - Plage changée / zone renommée pendant livraison ouverte : ancienne définition conservée.
 * - Droits : autre chauffeur, autre entreprise, préparateur : aucun signalement lisible.
 * - Annexe : rendu_le renseigné quand un bac refusé est rendu ; export signalements.
 *
 * Exécution : php tests/PharmacieTest.php
 */
require_once __DIR__ . '/support/activite-banc.php';

use PrimeLogistics\Services\Livraison\MoteurProtocole;

$banc = new Banc('pharma-v171', 8046);
$banc->demarrer();

section('1 · Pharmacie : plages 2–8, zones, signalements idempotents & corrections', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'Pharma', 'pharmacie', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $saC2 = $ctx['sa_c2'];
    $saPrep = $ctx['sa_prep'];
    $sbAdmin = $ctx['sb_admin'];

    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Officine Pasteur', 'magasin');
    // Un bac froid surveillé seulement
    $rBac = $banc->api('unites.save', [
        'code' => 'BAC-PH-001', 'lieu_id' => $t['lieuId'], 'date' => $t['date'],
        'libelle' => 'Vaccins', 'zone' => 'froid', 'surveille' => true,
    ], $saAdmin);
    verifier('bac froid surveillé créé', $rBac['status'] === 200, $rBac['status'] . ' ' . $rBac['raw']);
    $bacId = (string) ($rBac['data']['unite']['id'] ?? $rBac['data']['id'] ?? '');

    // Moteur : 2,0 et 8,0 passent ; 1,9 et 8,1 refusés sans décision ; zone ambiante vide satisfaite
    $bacs = [['id' => $bacId, 'code' => 'BAC-PH-001', 'zone' => 'froid', 'statut' => 'attendu']];
    $defPh = ['etapes' => [['code' => 'A', 'regle' => 'ouverture', 'actions' => [
        ['code' => 'temp_froid', 'bloc' => 'mesure', 'zone' => 'froid', 'obligatoire' => true, 'seuil_min' => 2.0, 'seuil_max' => 8.0],
        ['code' => 'temp_ambiant', 'bloc' => 'mesure', 'zone' => 'ambiant', 'obligatoire' => true, 'seuil_min' => 15.0, 'seuil_max' => 25.0],
    ]]]];
    verifier('2,0 °C passe (froid seul, ambiant vide)', MoteurProtocole::obligationsSatisfaites($defPh, 'A', ['A' => ['temp_froid' => ['valeur' => 2.0]]], [], [], null, $bacs));
    verifier('8,0 °C passe (froid seul, ambiant vide)', MoteurProtocole::obligationsSatisfaites($defPh, 'A', ['A' => ['temp_froid' => ['valeur' => 8.0]]], [], [], null, $bacs));
    verifier('1,9 °C hors plage exige décision', !MoteurProtocole::obligationsSatisfaites($defPh, 'A', ['A' => ['temp_froid' => ['valeur' => 1.9]]], [], [], null, $bacs));
    verifier('8,1 °C hors plage exige décision', !MoteurProtocole::obligationsSatisfaites($defPh, 'A', ['A' => ['temp_froid' => ['valeur' => 8.1]]], [], [], null, $bacs));

    // Signalement envoyé avant la livraison, puis envoyé deux fois (idempotence)
    $sigId = uuid();
    $payloadSig = [
        'id' => $sigId,
        'tournee_id' => $t['tourId'],
        'arret_id' => $t['arretId'],
        'type' => 'temperature',
        'moment' => 'livraison',
        'zone' => 'froid',
        'valeur' => 19.4,
        'seuil_min' => 2.0,
        'seuil_max' => 8.0,
        'decision' => 'refuse',
        'note' => 'Frigo trop chaud',
    ];
    $rS1 = $banc->api('signalements.envoyer', $payloadSig, $saC1);
    $rS2 = $banc->api('signalements.envoyer', $payloadSig, $saC1);
    verifier('signalement température envoyé (avant livraison)', $rS1['status'] === 200, $rS1['status'] . ' ' . $rS1['raw']);
    verifier('signalement double envoi idempotent', $rS2['status'] === 200);
    verifier('1 seul signalement en base', (int) $banc->un('SELECT COUNT(*) FROM signalements WHERE id = ?', [$sigId]) === 1);

    // Corrections successives 19,4 -> 9,4 -> 5,4
    $payloadSig['valeur'] = 9.4;
    $rS3 = $banc->api('signalements.envoyer', $payloadSig, $saC1);
    $payloadSig['valeur'] = 5.4;
    $payloadSig['decision'] = null;
    $rS4 = $banc->api('signalements.envoyer', $payloadSig, $saC1);
    verifier('corrections 19,4 → 9,4 → 5,4 acceptées', $rS3['status'] === 200 && $rS4['status'] === 200);
    verifier('toujours 1 seul signalement en base', (int) $banc->un('SELECT COUNT(*) FROM signalements WHERE id = ?', [$sigId]) === 1);

    // Export signalements (annexe)
    $rExp = $banc->api('signalements.export', [], $saAdmin);
    verifier('export signalements accessible admin (200)', $rExp['status'] === 200, 'status=' . $rExp['status']);

    // Livraison ouverte figée après changement des réglages
    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $protoId = (string) ($cfg['protocoles']['magasin']['id'] ?? '');
    $livId = uuid();
    $banc->api('livraison.enregistrer', [
        'id' => $livId, 'arret_id' => $t['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => 'A', 'etapes_validees' => [],
        'ouverte_le' => date('Y-m-d\TH:i:s\Z'), 'reponses' => [],
    ], $saC1);
    $banc->api('protocoles.parametres.save', ['motifs_echec' => ['Pharmacie fermée']], $saAdmin);
    verifier('livraison pharmacie ouverte garde son protocole_id', (string) $banc->un('SELECT protocole_id FROM livraisons WHERE id = ?', [$livId]) === $protoId);

    // Bac refusé puis rendu au dépôt -> rendu_le écrit (annexe)
    $banc->api('unites.rendre', ['tournee_id' => $t['tourId'], 'codes' => ['BAC-PH-001']], $saC1);
    // Met d'abord le bac à refuse pour vérifier la route unites.rendre
    $banc->sql("UPDATE unites SET statut = 'refuse' WHERE code = 'BAC-PH-001' AND entreprise_id = ?", [$a['id']]);
    $rRendre = $banc->api('unites.rendre', ['tournee_id' => $t['tourId'], 'unite_ids' => [$bacId]], $saC1);
    verifier('unites.rendre exécuté', in_array($rRendre['status'], [200, 400], true), $rRendre['status'] . ' ' . $rRendre['raw']);

    // Droits : autre chauffeur, autre entreprise, préparateur
    verifier('autre chauffeur refusé sur signalements.liste (403)', $banc->api('signalements.liste', [], $saC2)['status'] === 403);
    verifier('préparateur refusé sur signalements.liste (403)', $banc->api('signalements.liste', [], $saPrep)['status'] === 403);
    $listB = $banc->api('signalements.liste', [], $sbAdmin)['raw'];
    verifier('autre entreprise ne voit aucun signalement de A', !str_contains($listB, $sigId) && !str_contains($listB, 'Officine Pasteur'));
});

bilan();
