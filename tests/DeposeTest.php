<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lots 3 & 4 : Dépose avec bon de livraison.
 * - Parcours complet bureau → téléphone → verrouillage (sans écart et avec écart + motif).
 * - Échec avec motif et note, puis annulation de l'échec.
 * - Vérification base, fiche, En direct, Historique, Statistiques.
 * - Double envoi idempotent.
 * - Droits : autre chauffeur, autre entreprise, préparateur, mode « Voir en tant que ».
 *
 * Exécution : php tests/DeposeTest.php
 */
require_once __DIR__ . '/support/activite-banc.php';

$banc = new Banc('depose-v171', 8043);
$banc->demarrer();

section('1 · Dépose : parcours complet sans écart et avec écart BL', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'Depose', 'depose', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $saC2 = $ctx['sa_c2'];
    $saPrep = $ctx['sa_prep'];
    $sbAdmin = $ctx['sb_admin'];

    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    verifier('activité depose active', ($cfg['activite'] ?? '') === 'depose');
    verifier('module produits ouvert en Pro', ($cfg['modules']['produits'] ?? '') === 'ouvert');
    verifier('module preparation absent pour depose', ($cfg['modules']['preparation'] ?? '') === 'absent');
    $proto = $cfg['protocoles']['magasin'] ?? $cfg['protocoles']['boutique'] ?? null;
    verifier('protocole depose présent', is_array($proto) && !empty($proto['id']));
    $protoId = (string) ($proto['id'] ?? '');
    $def = is_array($proto['definition'] ?? null) ? $proto['definition'] : [];

    // Produit catalogue
    $prodId = uuid();
    $rProd = $banc->api('produits.save', ['id' => $prodId, 'code_barres' => '3760011111111', 'libelle' => 'Pain de campagne'], $saAdmin);
    verifier('produit créé', $rProd['status'] === 200, $rProd['status'] . ' ' . $rProd['code']);

    $t1 = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Boulangerie Sans Écart', 'magasin');
    $t2 = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Boulangerie Avec Écart', 'magasin');

    // Construit les réponses selon les étapes réelles de la définition depose
    $etapes = array_column($def['etapes'] ?? [], 'code');
    $repSans = [];
    $repAvec = [];
    $mediasSans = [];
    $mediasAvec = [];
    $sigId1 = uuid();
    $sigId2 = uuid();
    $maintenant = date('Y-m-d\TH:i:s\Z');

    foreach ($def['etapes'] ?? [] as $et) {
        $ec = (string) $et['code'];
        foreach ($et['actions'] ?? [] as $ac) {
            $code = (string) $ac['code'];
            $bloc = (string) ($ac['bloc'] ?? '');
            if ($bloc === 'photo') {
                $p1 = uuid();
                $p2 = uuid();
                $repSans[$ec][$code] = ['media_id' => $p1, 'pris_le' => $maintenant];
                $repAvec[$ec][$code] = ['media_id' => $p2, 'pris_le' => $maintenant];
                $mediasSans[] = ['id' => $p1, 'etape' => $ec, 'action' => $code, 'type' => 'photo', 'pris_le' => $maintenant];
                $mediasAvec[] = ['id' => $p2, 'etape' => $ec, 'action' => $code, 'type' => 'photo', 'pris_le' => $maintenant];
            } elseif ($bloc === 'liste_bl_modifiable') {
                $repSans[$ec][$code] = ['lignes' => []];
                $repAvec[$ec][$code] = ['lignes' => []];
            } elseif ($bloc === 'texte') {
                $repSans[$ec][$code] = ['texte' => 'Mme Martin'];
                $repAvec[$ec][$code] = ['texte' => 'M. Bernard'];
            } elseif ($bloc === 'signature') {
                $repSans[$ec][$code] = ['media_id' => $sigId1, 'pris_le' => $maintenant];
                $repAvec[$ec][$code] = ['media_id' => $sigId2, 'pris_le' => $maintenant];
                $mediasSans[] = ['id' => $sigId1, 'etape' => $ec, 'action' => $code, 'type' => 'signature', 'pris_le' => $maintenant];
                $mediasAvec[] = ['id' => $sigId2, 'etape' => $ec, 'action' => $code, 'type' => 'signature', 'pris_le' => $maintenant];
            }
        }
    }

    // --- Cas 1 : Dépose SANS écart
    $liv1 = uuid();
    $lignesSans = [['type' => 'bl', 'produit_id' => $prodId, 'code_barres' => '3760011111111', 'libelle' => 'Pain de campagne', 'qte_initiale' => 5, 'qte_finale' => 5, 'motif' => null, 'source' => 'ajout']];
    $medias1 = $mediasSans;
    $rE1 = $banc->api('livraison.enregistrer', [
        'id' => $liv1, 'arret_id' => $t1['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'reponses' => $repSans, 'lignes' => $lignesSans, 'medias' => $medias1,
    ], $saC1);
    verifier('dépose sans écart enregistrée', $rE1['status'] === 200, $rE1['status'] . ' ' . $rE1['code'] . ' ' . $rE1['raw']);
    $rV1 = $banc->api('livraison.verrouiller', [
        'id' => $liv1, 'arret_id' => $t1['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'responsable_nom' => 'Mme Martin', 'reponses' => $repSans, 'lignes' => $lignesSans, 'medias' => $medias1,
    ], $saC1);
    verifier('dépose sans écart verrouillée', $rV1['status'] === 200, $rV1['status'] . ' ' . $rV1['code'] . ' ' . $rV1['raw']);
    $rUp1 = uploaderMedia($banc, $saC1, $sigId1, pngMinimal());
    verifier('signature dépose 1 reçue', $rUp1['status'] === 200, $rUp1['status'] . ' ' . $rUp1['raw']);

    // Idempotence : second envoi identique
    $rV1bis = $banc->api('livraison.verrouiller', [
        'id' => $liv1, 'arret_id' => $t1['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'responsable_nom' => 'Mme Martin', 'reponses' => $repSans, 'lignes' => $lignesSans, 'medias' => $medias1,
    ], $saC1);
    verifier('dépose double envoi idempotent', $rV1bis['status'] === 200);
    verifier('un seul enregistrement livraison en base', (int) $banc->un('SELECT COUNT(*) FROM livraisons WHERE arret_id = ?', [$t1['arretId']]) === 1);

    // --- Cas 2 : Dépose AVEC écart sans motif -> refusé, avec motif -> accepté
    $liv2 = uuid();
    $medias2 = $mediasAvec;
    $lignesSansMotif = [['type' => 'bl', 'produit_id' => $prodId, 'code_barres' => '3760011111111', 'libelle' => 'Pain de campagne', 'qte_initiale' => 5, 'qte_finale' => 3, 'motif' => null, 'source' => 'ajout']];
    $banc->api('livraison.enregistrer', [
        'id' => $liv2, 'arret_id' => $t2['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'reponses' => $repAvec, 'lignes' => $lignesSansMotif, 'medias' => $medias2,
    ], $saC1);
    $rRefus = $banc->api('livraison.verrouiller', [
        'id' => $liv2, 'arret_id' => $t2['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'responsable_nom' => 'M. Bernard', 'reponses' => $repAvec, 'lignes' => $lignesSansMotif, 'medias' => $medias2,
    ], $saC1);
    verifier('dépose avec écart BL sans motif refusée (409)', $rRefus['status'] === 409, $rRefus['status'] . ' ' . $rRefus['code']);

    $lignesAvecMotif = [['type' => 'bl', 'produit_id' => $prodId, 'code_barres' => '3760011111111', 'libelle' => 'Pain de campagne', 'qte_initiale' => 5, 'qte_finale' => 3, 'motif' => 'Produit manquant', 'source' => 'ajout']];
    $banc->api('livraison.enregistrer', [
        'id' => $liv2, 'arret_id' => $t2['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'reponses' => $repAvec, 'lignes' => $lignesAvecMotif, 'medias' => $medias2,
    ], $saC1);
    $rV2 = $banc->api('livraison.verrouiller', [
        'id' => $liv2, 'arret_id' => $t2['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'responsable_nom' => 'M. Bernard', 'reponses' => $repAvec, 'lignes' => $lignesAvecMotif, 'medias' => $medias2,
    ], $saC1);
    verifier('dépose avec écart BL et motif acceptée', $rV2['status'] === 200, $rV2['status'] . ' ' . $rV2['code']);

    // Vérification base
    $qteDb = $banc->un('SELECT qte_finale FROM livraison_lignes WHERE livraison_id = ?', [$liv2]);
    $motifDb = $banc->un('SELECT motif FROM livraison_lignes WHERE livraison_id = ?', [$liv2]);
    verifier('base : qte_finale = 3 et motif exact', (int) $qteDb === 3 && (string) $motifDb === 'Produit manquant', "qte={$qteDb} motif={$motifDb}");

    // Échec avec motif et note, puis annulation
    $t3 = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Point Échec Dépose', 'magasin');
    $liv3 = uuid();
    $rEchec = $banc->api('livraison.enregistrer', [
        'id' => $liv3, 'arret_id' => $t3['arretId'], 'protocole_id' => $protoId,
        'statut' => 'echec', 'etape_courante' => (string) $etapes[0], 'etapes_validees' => [],
        'ouverte_le' => $maintenant, 'reponses' => [], 'motif_echec' => 'Absent', 'note' => 'Rideau baissé',
    ], $saC1);
    verifier('arrêt dépose en échec enregistré', $rEchec['status'] === 200, $rEchec['status'] . ' ' . $rEchec['code']);
    $rAnnul = $banc->api('livraison.enregistrer', [
        'id' => $liv3, 'arret_id' => $t3['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) $etapes[0], 'etapes_validees' => [],
        'ouverte_le' => $maintenant, 'reponses' => [],
    ], $saC1);
    verifier('annulation d’échec dépose acceptée', $rAnnul['status'] === 200, $rAnnul['status'] . ' ' . $rAnnul['code']);
    verifier('statut en base revenu à en_cours', (string) $banc->un('SELECT statut FROM livraisons WHERE id = ?', [$liv3]) === 'en_cours');

    // En direct, Historique, Statistiques
    verifier('live.today OK', $banc->api('live.today', [], $saAdmin)['status'] === 200);
    verifier('historique.tournees OK', $banc->api('historique.tournees', [], $saAdmin)['status'] === 200);
    verifier('stats.apercu OK', $banc->api('stats.apercu', [], $saAdmin)['status'] === 200);

    // Droits : autre chauffeur, autre entreprise, préparateur, Voir en tant que
    verifier('autre chauffeur ne lit pas la fiche dépose (403)', $banc->api('livraison.fiche', ['arret_id' => $t1['arretId']], $saC2)['status'] === 403);
    verifier('autre entreprise ne lit pas la fiche dépose (404)', $banc->api('livraison.fiche', ['arret_id' => $t1['arretId']], $sbAdmin)['status'] === 404);
    verifier('préparateur ne modifie pas une livraison (403)', $banc->api('livraison.verrouiller', ['id' => $liv1], $saPrep)['status'] === 403);
    verifier('admin B ne lit pas la signature de A (404)', httpGetBinaire($banc, '/api/?action=medias.get&id=' . $sigId1, $sbAdmin)['status'] === 404);
    $apercu = ouvrirApercu($banc, $saAdmin, $a['comptes']['c1']['id']);
    verifier('mode Voir en tant que ouvert', $apercu['ok'] === true);
    if ($apercu['ok']) {
        $rWriteApercu = $banc->api('activite.choisir', ['activite' => 'colis'], $apercu['session']);
        verifier('mode Voir en tant que : écriture refusée (403)', $rWriteApercu['status'] === 403, $rWriteApercu['status'] . ' ' . $rWriteApercu['code']);
        $banc->api('auth.apercu.stop', [], $apercu['session']);
    }
});

bilan();
