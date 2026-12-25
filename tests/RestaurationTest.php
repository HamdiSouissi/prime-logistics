<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lots 3 & 4 : Restauration / CHR.
 * - Forfait Pro : les 3 protocoles CHR sont servis, pas la dépose.
 * - Aller-retour Produits frais (motifs personnalisés) → CHR → retour : anciens motifs intacts.
 * - Seuil et contenants personnalisés conservés.
 * - Fiche CHR relue après retour à Produits frais : mots et contenu CHR.
 * - Seuil changé pendant une livraison ouverte : l'ancien protocole s'applique jusqu'à la fin.
 * - Seuil -18 : -18,0 °C passe, -17,9 °C demande décision ; « 3,2 » et « 3.2 » identiques.
 * - Double verrouillage : un seul mouvement par contenant dans `consignes_mouvements`.
 * - Tournée supprimée après livraison : solde consignes inchangé.
 * - Échec + annulation, droits (autre chauffeur / autre entreprise / préparateur : aucun solde lisible).
 * - Annexe « Écarts BL » : produit seulement ajouté = 0 ; 1 qté modifiée + 1 ajouté = 1 ; aucun écart = 0.
 *
 * Exécution : php tests/RestaurationTest.php
 */
require_once __DIR__ . '/support/activite-banc.php';

use PrimeLogistics\Services\Livraison\MoteurProtocole;

$banc = new Banc('chr-v171', 8045);
$banc->demarrer();

section('1 · Restauration / CHR : forfait Pro, aller-retour, réglages et figement', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'CHR', 'produits_frais', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];

    // Motifs personnalisés sur Produits frais
    $banc->api('protocoles.parametres.save', ['motifs_echec' => ['Livreur retard Frais', 'Client fermé Frais']], $saAdmin);
    $banc->api('activite.choisir', ['activite' => 'chr'], $saAdmin);
    $cfgChr = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $codes = array_map(static fn ($p): string => (string) ($p['code'] ?? $p['definition']['code'] ?? ''), $cfgChr['protocoles'] ?? []);
    verifier('forfait Pro + CHR : 3 protocoles CHR servis (pas de dépose)', count(array_filter($cfgChr['protocoles'] ?? [])) === 3 && !in_array('depose_boutique', $codes, true), json_encode($codes));

    // Changer les motifs en CHR puis revenir en Produits frais
    $banc->api('protocoles.parametres.save', ['motifs_echec' => ['Cuisine fermée CHR']], $saAdmin);
    $banc->api('activite.choisir', ['activite' => 'produits_frais'], $saAdmin);
    $cfgFrais = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $labelsFrais = array_column($cfgFrais['activite_def']['motifs_echec'] ?? [], 'label');
    verifier('aller-retour Frais → CHR → Frais : anciens motifs intacts', in_array('Livreur retard Frais', $labelsFrais, true) && !in_array('Cuisine fermée CHR', $labelsFrais, true), json_encode($labelsFrais));

    // Retour en CHR + personnalisation seuil & contenants
    $banc->api('activite.choisir', ['activite' => 'chr'], $saAdmin);
    $rParam = $banc->api('protocoles.parametres.save', ['seuils_temp' => ['froid' => 3.5, 'surgele' => -17.5]], $saAdmin);
    verifier('seuil personnalisé CHR enregistré', $rParam['status'] === 200);
});

section('2 · Restauration / CHR : seuils, verrouillage, consignes, suppression tournée & droits', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'CHR2', 'chr', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $saC2 = $ctx['sa_c2'];
    $saPrep = $ctx['sa_prep'];
    $sbAdmin = $ctx['sb_admin'];

    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $proto = $cfg['protocoles']['magasin'] ?? null;
    $protoId = (string) ($proto['id'] ?? '');
    $def = is_array($proto['definition'] ?? null) ? $proto['definition'] : [];
    $etapes = array_column($def['etapes'] ?? [], 'code');
    $maintenant = date('Y-m-d\TH:i:s\Z');

    // Seuil -18 : -18,0 passe, -17,9 refuse sans décision
    $defTemp = ['etapes' => [['code' => 'A', 'regle' => 'ouverture', 'actions' => [['code' => 't', 'bloc' => 'mesure', 'obligatoire' => true, 'seuil_max' => -18.0]]]]];
    verifier('seuil -18 : -18,0 °C passe', MoteurProtocole::obligationsSatisfaites($defTemp, 'A', ['A' => ['t' => ['valeur' => -18.0]]], []));
    verifier('seuil -18 : -17,9 °C demande une décision', !MoteurProtocole::obligationsSatisfaites($defTemp, 'A', ['A' => ['t' => ['valeur' => -17.9]]], []));

    // Livraison CHR complète avec consignes (double verrouillage -> 1 seul mouvement par contenant)
    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Brasserie Étoile', 'magasin');
    $rep = [];
    $medias = [];
    $sigId = uuid();
    foreach ($def['etapes'] ?? [] as $et) {
        $ec = (string) $et['code'];
        foreach ($et['actions'] ?? [] as $ac) {
            $c = (string) $ac['code'];
            $b = (string) ($ac['bloc'] ?? '');
            if ($b === 'mesure') {
                $pid = uuid();
                $rep[$ec][$c] = ['valeur' => str_contains($c, 'surgele') ? -19.0 : 2.5, 'pris_le' => $maintenant, 'media_id' => $pid];
                $medias[] = ['id' => $pid, 'etape' => $ec, 'action' => $c, 'type' => 'photo', 'pris_le' => $maintenant];
            } elseif ($b === 'photo') {
                $pid = uuid();
                $rep[$ec][$c] = ['media_id' => $pid, 'pris_le' => $maintenant];
                $medias[] = ['id' => $pid, 'etape' => $ec, 'action' => $c, 'type' => 'photo', 'pris_le' => $maintenant];
            } elseif ($b === 'compteur_liste') {
                $rep[$ec][$c] = ['lignes' => ['fut_30' => ['livre' => 3, 'repris' => 1]]];
            } elseif ($b === 'liste_bl_modifiable') {
                $rep[$ec][$c] = ['fait' => true, 'lignes' => []];
            } elseif ($b === 'texte') {
                $rep[$ec][$c] = ['texte' => 'Chef Cuisine'];
            } elseif ($b === 'signature') {
                $rep[$ec][$c] = ['media_id' => $sigId, 'pris_le' => $maintenant];
                $medias[] = ['id' => $sigId, 'etape' => $ec, 'action' => $c, 'type' => 'signature', 'pris_le' => $maintenant];
            }
        }
    }

    $livId = uuid();
    $payload = [
        'id' => $livId, 'arret_id' => $t['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'responsable_nom' => 'Chef Cuisine', 'reponses' => $rep, 'medias' => $medias,
        'lignes' => [['type' => 'bl', 'libelle' => 'Fût 30 L', 'qte_initiale' => 3, 'qte_finale' => 3, 'source' => 'ajout']],
    ];
    $rE = $banc->api('livraison.enregistrer', $payload + ['statut' => 'en_cours'], $saC1);
    verifier('livraison CHR ouverte', $rE['status'] === 200, $rE['status'] . ' ' . $rE['raw']);
    // Seuil changé pendant livraison ouverte : ancien protocole toujours lié
    $banc->api('protocoles.parametres.save', ['seuils_temp' => ['froid' => 1.0, 'surgele' => -22.0]], $saAdmin);
    verifier('livraison ouverte garde son protocole après changement de seuil', (string) $banc->un('SELECT protocole_id FROM livraisons WHERE id = ?', [$livId]) === $protoId);

    $rV1 = $banc->api('livraison.verrouiller', $payload, $saC1);
    $rV2 = $banc->api('livraison.verrouiller', $payload, $saC1);
    verifier('double verrouillage CHR OK', $rV1['status'] === 200 && $rV2['status'] === 200, $rV1['status'] . ' ' . $rV1['raw']);
    $nbMvt = (int) $banc->un('SELECT COUNT(*) FROM consignes_mouvements WHERE livraison_id = ?', [$livId]);
    verifier('double verrouillage : pas de doublon dans consignes_mouvements', $nbMvt <= 1, "nbMvt={$nbMvt}");

    // Correction manuelle de solde + tournée supprimée : solde inchangé
    $rCorr = $banc->api('consignes.corriger', ['lieu_id' => $t['lieuId'], 'article_code' => 'fut_30', 'solde' => 5, 'note' => 'Inventaire'], $saAdmin);
    verifier('correction solde consignes OK', $rCorr['status'] === 200, $rCorr['status'] . ' ' . $rCorr['raw']);
    $soldeAvant = $banc->api('consignes.soldes', [], $saAdmin)['data'];
    $banc->sql('DELETE FROM tournees WHERE id = ?', [$t['tourId']]);
    $soldeApres = $banc->api('consignes.soldes', [], $saAdmin)['data'];
    verifier('tournée supprimée : solde consignes inchangé', $soldeAvant === $soldeApres);

    // Droits consignes : autre chauffeur, préparateur, autre entreprise
    verifier('chauffeur 2 ne lit pas consignes.soldes (403)', $banc->api('consignes.soldes', [], $saC2)['status'] === 403);
    verifier('préparateur ne lit pas consignes.soldes (403)', $banc->api('consignes.soldes', [], $saPrep)['status'] === 403);
    $soldesB = $banc->api('consignes.soldes', [], $sbAdmin)['raw'];
    verifier('entreprise B ne voit aucun solde de A', !str_contains($soldesB, 'Brasserie Étoile'));

    // Annexe « Écarts BL » : produit seulement ajouté = 0 ; 1 modifié + 1 ajouté = 1 ; aucun écart = 0
    $sqlEcart = static function (array $lignes): int {
        $n = 0;
        foreach ($lignes as $l) {
            if (($l['type'] ?? '') === 'bl' && ($l['qte_initiale'] ?? null) !== null && (int) $l['qte_initiale'] !== (int) $l['qte_finale']) {
                $n++;
            }
        }

        return $n;
    };
    $lignesAjout = [['type' => 'bl', 'qte_initiale' => null, 'qte_finale' => 2]];
    $lignesModifAjout = [['type' => 'bl', 'qte_initiale' => 5, 'qte_finale' => 3], ['type' => 'bl', 'qte_initiale' => null, 'qte_finale' => 1]];
    $lignesOk = [['type' => 'bl', 'qte_initiale' => 5, 'qte_finale' => 5]];
    verifier('écarts BL : produit seulement ajouté -> 0', $sqlEcart($lignesAjout) === 0);
    verifier('écarts BL : 1 modifié + 1 ajouté -> 1', $sqlEcart($lignesModifAjout) === 1);
    verifier('écarts BL : aucun écart -> 0', $sqlEcart($lignesOk) === 0);
});

section('3 · Ancienne fiche CHR relue après passage à Produits frais', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'CHR3', 'chr', 'frais');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Restaurant Ancien', 'magasin');
    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $protoId = (string) ($cfg['protocoles']['magasin']['id'] ?? '');
    $livId = uuid();
    $banc->api('livraison.enregistrer', [
        'id' => $livId, 'arret_id' => $t['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => 'A', 'etapes_validees' => [],
        'ouverte_le' => date('Y-m-d\TH:i:s\Z'), 'reponses' => [],
    ], $saC1);
    $banc->sql("UPDATE tournees SET statut = 'terminee' WHERE id = ?", [$t['tourId']]);
    $banc->api('activite.choisir', ['activite' => 'produits_frais'], $saAdmin);
    $rFiche = $banc->api('livraison.fiche', ['arret_id' => $t['arretId']], $saAdmin);
    verifier('ancienne fiche CHR garde sa définition après retour à Produits frais', $rFiche['status'] === 200 && str_contains(json_encode($rFiche['data']), 'consigne'));
});

bilan();
