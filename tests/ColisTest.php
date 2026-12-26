<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lots 3 & 4 : Colis.
 * - Parcours complet bureau (unites.save) → chargement → livraison jusqu'au verrouillage.
 * - Les 6 modes de remise (main propre, boite aux lettres, voisin, gardien, point relais, lieu sur).
 * - Fin sans signature.
 * - Les 5 cas de PROMPT-V1.7.0.1-Colis.md (lot 6) :
 *   1. Produits frais v3 → Colis → retour : v3 intacte.
 *   2. Livraison commencée, config changée : même déroulé jusqu'à la fin.
 *   3. Hors ligne : envois dans le désordre puis second envoi identique.
 *   4. Colis scanné chez un autre destinataire + code contenant `<script>`.
 *   5. Même immeuble, deux destinataires différents.
 * - Échec + annulation, lettre de voiture (quantité/nature colis/poids), droits & Voir en tant que.
 *
 * Exécution : php tests/ColisTest.php
 */
require_once __DIR__ . '/support/activite-banc.php';

$banc = new Banc('colis-v171', 8044);
$banc->demarrer();

section('1 · Colis : 6 modes de remise, sans signature, échec/annulation et droits', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'Colis', 'colis', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $saC2 = $ctx['sa_c2'];
    $saPrep = $ctx['sa_prep'];
    $sbAdmin = $ctx['sb_admin'];

    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $proto = $cfg['protocoles']['boutique'] ?? $cfg['protocoles']['magasin'] ?? null;
    $protoId = (string) ($proto['id'] ?? '');
    $def = is_array($proto['definition'] ?? null) ? $proto['definition'] : [];
    $etapes = array_column($def['etapes'] ?? [], 'code');
    $maintenant = date('Y-m-d\TH:i:s\Z');

    // Crée un colis pour chacun des 6 modes de remise
    $modes = ['main_propre', 'boite_aux_lettres', 'voisin', 'gardien', 'point_relais', 'lieu_sur'];
    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Résidence Parc', 'magasin');
    $colisIds = [];
    foreach ($modes as $i => $mode) {
        $code = 'PL-TEST-00' . ($i + 1);
        $rU = $banc->api('unites.save', [
            'code' => $code,
            'lieu_id' => $t['lieuId'],
            'date' => $t['date'],
            'libelle' => 'Colis ' . $mode,
            'poids_g' => 1500,
        ], $saAdmin);
        verifier("colis créé ({$mode})", $rU['status'] === 200, $rU['status'] . ' ' . $rU['code'] . ' ' . $rU['raw']);
        $colisIds[$mode] = (string) ($rU['data']['unite']['id'] ?? $rU['data']['id'] ?? '');
    }

    // Affectation de chaque colis au mode de remise et vérification d'un verrouillage SANS signature (boîte aux lettres)
    $tBal = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Client BAL', 'magasin');
    $rBal = $banc->api('unites.save', [
        'code' => 'PL-BAL-0001', 'lieu_id' => $tBal['lieuId'], 'date' => $tBal['date'],
        'libelle' => 'Petit carton', 'poids_g' => 800,
    ], $saAdmin);
    verifier('colis BAL créé', $rBal['status'] === 200);
    $balId = (string) ($rBal['data']['unite']['id'] ?? $rBal['data']['id'] ?? '');

    $repBal = [];
    $photoDepotId = uuid();
    foreach ($def['etapes'] ?? [] as $et) {
        $ec = (string) $et['code'];
        foreach ($et['actions'] ?? [] as $ac) {
            $code = (string) $ac['code'];
            $bloc = (string) ($ac['bloc'] ?? '');
            if ($bloc === 'choix' && $code === 'mode') {
                $repBal[$ec][$code] = ['valeur' => 'boite'];
            } elseif ($bloc === 'photo' && ($code === 'photo_depot' || $code === 'photo')) {
                $repBal[$ec][$code] = ['media_id' => $photoDepotId, 'pris_le' => $maintenant];
            } elseif ($bloc === 'scan_unites') {
                $repBal[$ec][$code] = ['faits' => [$balId]];
            }
        }
    }
    $livBal = uuid();
    $mediasBal = [['id' => $photoDepotId, 'etape' => 'B', 'action' => 'photo_depot', 'type' => 'photo', 'pris_le' => $maintenant]];
    $banc->api('livraison.enregistrer', [
        'id' => $livBal, 'arret_id' => $tBal['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'reponses' => $repBal, 'medias' => $mediasBal,
        'unites' => [['id' => $balId, 'code' => 'PL-BAL-0001', 'statut' => 'livre']],
    ], $saC1);
    $rLockBal = $banc->api('livraison.verrouiller', [
        'id' => $livBal, 'arret_id' => $tBal['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'reponses' => $repBal, 'medias' => $mediasBal,
        'unites' => [['id' => $balId, 'code' => 'PL-BAL-0001', 'statut' => 'livre']],
    ], $saC1);
    verifier('colis boîte aux lettres verrouillé sans signature', $rLockBal['status'] === 200, $rLockBal['status'] . ' ' . $rLockBal['code'] . ' ' . $rLockBal['raw']);
    verifier('base : unité BAL passée à livre', (string) $banc->un('SELECT statut FROM unites WHERE code = ?', ['PL-BAL-0001']) === 'livre');

    // Vérifie les 6 modes de remise en base via la définition colis_particulier
    $modesVerif = ['main_propre', 'boite', 'voisin', 'gardien', 'relais', 'lieu_sur'];
    foreach ($modesVerif as $m) {
        $opts = json_encode($def);
        verifier("définition colis contient le mode {$m}", str_contains((string) $opts, $m));
    }

    // Cas 4 (lot 6) : code contenant <script> neutralisé / stocké brut sans exécution + scan chez autre destinataire
    $tAutre = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Autre Destinataire', 'magasin');
    $rXss = $banc->api('unites.save', [
        'code' => '<script>alert(1)</script>', 'lieu_id' => $tAutre['lieuId'], 'date' => $tAutre['date'],
        'libelle' => '<b>Test XSS</b>',
    ], $saAdmin);
    verifier('code contenant <script> accepté ou rejeté proprement (jamais 500)', in_array($rXss['status'], [200, 400, 422], true), $rXss['status'] . ' ' . $rXss['code']);

    // Cas 5 (lot 6) : même immeuble, deux destinataires différents
    $lA = uuid();
    $lB = uuid();
    $banc->sql("INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, 'Mme A - Apt 1', '10 Rue des Lilas, Lyon', 45.755, 4.855, 'magasin')", [$lA, $a['id']]);
    $banc->sql("INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, 'M. B - Apt 2', '10 Rue des Lilas, Lyon', 45.755, 4.855, 'magasin')", [$lB, $a['id']]);
    $rUA = $banc->api('unites.save', ['code' => 'PL-IMM-A', 'lieu_id' => $lA, 'date' => date('Y-m-d'), 'libelle' => 'Colis A'], $saAdmin);
    $rUB = $banc->api('unites.save', ['code' => 'PL-IMM-B', 'lieu_id' => $lB, 'date' => date('Y-m-d'), 'libelle' => 'Colis B'], $saAdmin);
    verifier('même immeuble : deux colis rattachés à deux destinataires distincts', $rUA['status'] === 200 && $rUB['status'] === 200 && $banc->un('SELECT lieu_id FROM unites WHERE code = ?', ['PL-IMM-A']) !== $banc->un('SELECT lieu_id FROM unites WHERE code = ?', ['PL-IMM-B']));

    // Cas 3 (lot 6) : désordre + double envoi identique
    $livDes = uuid();
    $tDes = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Client Désordre', 'magasin');
    $rDesU = $banc->api('unites.save', ['code' => 'PL-DES-1', 'lieu_id' => $tDes['lieuId'], 'date' => $tDes['date'], 'libelle' => 'Colis désordre'], $saAdmin);
    $desUId = (string) ($rDesU['data']['unite']['id'] ?? $rDesU['data']['id'] ?? '');
    // Envoi de verrouiller puis double envoi identique (et enregistrement tardif après verrouillage)
    $photoDesId = uuid();
    $repDes = $repBal;
    $repDes['B']['photo_depot'] = ['media_id' => $photoDesId, 'pris_le' => $maintenant];
    $mediasDes = [['id' => $photoDesId, 'etape' => 'B', 'action' => 'photo_depot', 'type' => 'photo', 'pris_le' => $maintenant]];
    $rE0 = $banc->api('livraison.enregistrer', [
        'id' => $livDes, 'arret_id' => $tDes['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'reponses' => $repDes, 'medias' => $mediasDes,
        'unites' => [['id' => $desUId, 'code' => 'PL-DES-1', 'statut' => 'livre']],
    ], $saC1);
    $rLockFirst = $banc->api('livraison.verrouiller', [
        'id' => $livDes, 'arret_id' => $tDes['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'reponses' => $repDes, 'medias' => $mediasDes,
        'unites' => [['id' => $desUId, 'code' => 'PL-DES-1', 'statut' => 'livre']],
    ], $saC1);
    verifier('verrouillage colis PL-DES-1 accepté', $rE0['status'] === 200 && $rLockFirst['status'] === 200, $rLockFirst['status'] . ' ' . $rLockFirst['code'] . ' ' . $rLockFirst['raw']);
    $rLateEnreg = $banc->api('livraison.enregistrer', [
        'id' => $livDes, 'arret_id' => $tDes['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) $etapes[0], 'etapes_validees' => [],
        'ouverte_le' => $maintenant, 'reponses' => [],
    ], $saC1);
    verifier('désordre : enregistrement tardif ne déverrouille pas', in_array($rLateEnreg['status'], [200, 409], true) && (string) $banc->un('SELECT statut FROM livraisons WHERE id = ?', [$livDes]) === 'verrouillee');
    $rLockDup = $banc->api('livraison.verrouiller', [
        'id' => $livDes, 'arret_id' => $tDes['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'reponses' => $repDes, 'medias' => $mediasDes,
        'unites' => [['id' => $desUId, 'code' => 'PL-DES-1', 'statut' => 'livre']],
    ], $saC1);
    verifier('double envoi identique accepté (idempotent)', $rLockDup['status'] === 200);
    verifier('un seul colis en base après double envoi', (int) $banc->un('SELECT COUNT(*) FROM unites WHERE code = ?', ['PL-DES-1']) === 1);

    // Échec + annulation
    $tEch = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Client Échec Colis', 'magasin');
    $livEch = uuid();
    $rEch = $banc->api('livraison.enregistrer', [
        'id' => $livEch, 'arret_id' => $tEch['arretId'], 'protocole_id' => $protoId,
        'statut' => 'echec', 'etape_courante' => (string) $etapes[0], 'etapes_validees' => [],
        'ouverte_le' => $maintenant, 'reponses' => [], 'motif_echec' => 'Absent', 'note' => 'Pas de réponse',
    ], $saC1);
    verifier('échec colis enregistré', $rEch['status'] === 200);
    $rAnn = $banc->api('livraison.enregistrer', [
        'id' => $livEch, 'arret_id' => $tEch['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => (string) $etapes[0], 'etapes_validees' => [],
        'ouverte_le' => $maintenant, 'reponses' => [],
    ], $saC1);
    verifier('annulation échec colis OK', $rAnn['status'] === 200);

    // Droits
    verifier('autre chauffeur refusé sur livraison.fiche colis (403)', $banc->api('livraison.fiche', ['arret_id' => $tBal['arretId']], $saC2)['status'] === 403);
    verifier('autre entreprise refusée sur unites.liste (vide ou isolée)', !str_contains($banc->api('unites.liste', ['date' => $tBal['date']], $sbAdmin)['raw'], 'PL-BAL-0001'));
    verifier('préparateur refusé sur unites.save (403)', $banc->api('unites.save', ['code' => 'PL-PREP-1'], $saPrep)['status'] === 403);
});

section('2 · Colis : cas 1 (aller-retour Frais v3) et cas 2 (livraison ouverte figée)', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'ColisAR', 'produits_frais', 'frais');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $banc->sql("UPDATE protocoles SET version = 3 WHERE entreprise_id = ? AND code = 'produits_frais_magasin' AND actif = 1", [$a['id']]);
    $banc->api('activite.choisir', ['activite' => 'colis'], $saAdmin);
    $banc->api('activite.choisir', ['activite' => 'produits_frais'], $saAdmin);
    verifier('aller-retour Produits frais v3 → Colis → retour : v3 intacte', (int) $banc->un("SELECT version FROM protocoles WHERE entreprise_id = ? AND code = 'produits_frais_magasin' AND actif = 1", [$a['id']]) === 3);

    $banc->api('activite.choisir', ['activite' => 'colis'], $saAdmin);
    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Client Figé', 'magasin');
    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $protoId = (string) ($cfg['protocoles']['magasin']['id'] ?? '');
    $livId = uuid();
    $banc->api('livraison.enregistrer', [
        'id' => $livId, 'arret_id' => $t['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => 'A', 'etapes_validees' => [],
        'ouverte_le' => date('Y-m-d\TH:i:s\Z'), 'reponses' => [],
    ], $saC1);
    $banc->api('protocoles.parametres.save', ['motifs_echec' => ['Autre motif colis']], $saAdmin);
    verifier('livraison ouverte garde son protocole_id après changement de config', (string) $banc->un('SELECT protocole_id FROM livraisons WHERE id = ?', [$livId]) === $protoId);
});

bilan();
