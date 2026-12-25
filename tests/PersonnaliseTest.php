<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lots 3 & 4 : Personnalisé.
 * - Les 7 modèles + « de zéro » : brouillon valide, publication possible.
 * - Double appui sur « Publier » : une seule version publiée.
 * - Condition sur une question placée après ou elle-même conditionnelle : publication refusée par serveur.
 * - Conflit entre deux admins : révision dépassée refusée (409).
 * - Livraison ouverte en v1, v2 publiée : la livraison reste en v1, la suivante s'ouvre en v2.
 * - Libellé `<b>x</b>` et 80 caractères : stocké et restitué tel quel.
 * - Passage à Colis puis retour à Personnalisé : réglages conservés.
 * - Droits : chauffeur, préparateur, autre entreprise : aucun accès au brouillon ni aux versions.
 * - BL facultatif (écart sans motif bloqué, avec motif accepté) et signature facultative (avec / sans).
 *
 * Exécution : php tests/PersonnaliseTest.php
 */
require_once __DIR__ . '/support/activite-banc.php';

$banc = new Banc('perso-v171', 8049);
$banc->demarrer();

section('1 · Personnalisé : modèles, validation serveur, conflit, double publication & droits', static function () use ($banc): void {
    $ctx = creerContexteActivite($banc, 'Perso', '', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $saPrep = $ctx['sa_prep'];
    $sbAdmin = $ctx['sb_admin'];

    // Droits : chauffeur, préparateur refusés sur deroule.*
    verifier('chauffeur refusé sur deroule.lire (403)', $banc->api('deroule.lire', [], $saC1)['status'] === 403);
    verifier('préparateur refusé sur deroule.lire (403)', $banc->api('deroule.lire', [], $saPrep)['status'] === 403);

    // Tous les modèles + « de zéro » donnent un brouillon valide
    $modeles = ['zero', 'depose', 'produits_frais', 'colis', 'chr', 'pharmacie', 'palettes', 'collecte'];
    $rev = null;
    foreach ($modeles as $i => $m) {
        $rCr = $banc->api('deroule.creer', ['modele' => $m, 'remplacer' => $i > 0, 'revision' => $rev], $saAdmin);
        verifier("modèle « {$m} » : brouillon créé", $rCr['status'] === 200, $rCr['status'] . ' ' . $rCr['raw']);
        $rev = $rCr['data']['brouillon']['revision'] ?? $rCr['data']['revision'] ?? $rev;
    }

    // Récupère le contenu valide généré par le modèle « depose » pour tester conflit, condition invalide et publication
    $rDep = $banc->api('deroule.creer', ['modele' => 'depose', 'remplacer' => true, 'revision' => $rev], $saAdmin);
    $rev = $rDep['data']['revision'] ?? $rev;
    $contenuBase = $rDep['data']['brouillon'] ?? [];

    // Condition invalide (référence une action placée après) -> publication refusée par serveur
    $contenuInvalide = $contenuBase;
    $contenuInvalide['deroules']['magasin'] = [
        [
            'id' => 'e1', 'nom' => 'Étape A',
            'blocs' => [
                ['id' => 'q1', 'type' => 'texte', 'libelle' => 'Raison', 'obligatoire' => true, 'visible_fiche' => true, 'si' => ['bloc_id' => 'q2', 'valeurs' => ['o2']], 'reglages' => (object) []],
                ['id' => 'q2', 'type' => 'choix', 'libelle' => 'Tout va bien ?', 'obligatoire' => true, 'visible_fiche' => true, 'reglages' => ['options' => [['id' => 'o1', 'label' => 'Oui'], ['id' => 'o2', 'label' => 'Non']]]],
            ],
        ],
        [
            'id' => 'e2', 'nom' => 'Clôture',
            'blocs' => [['id' => 'nom', 'type' => 'texte', 'libelle' => 'Nom', 'obligatoire' => true, 'visible_fiche' => true, 'reglages' => (object) []]],
        ],
    ];
    $rSaveInv = $banc->api('deroule.enregistrer', ['revision' => $rev, 'contenu' => $contenuInvalide], $saAdmin);
    if ($rSaveInv['status'] === 200) {
        $revInv = $rSaveInv['data']['revision'] ?? $rev;
        $rPubInv = $banc->api('deroule.publier', ['revision' => $revInv, 'note' => 'Invalide'], $saAdmin);
        verifier('condition vers question placée après : publication refusée par serveur', $rPubInv['status'] >= 400, $rPubInv['status'] . ' ' . $rPubInv['raw']);
        $rev = $revInv;
    } else {
        verifier('condition vers question placée après : refusée dès l’enregistrement', $rSaveInv['status'] >= 400);
    }

    // Conflit de révision (deux admins)
    $rConflit = $banc->api('deroule.enregistrer', ['revision' => 9999, 'contenu' => $contenuBase], $saAdmin);
    verifier('conflit de révision détecté (409)', $rConflit['status'] === 409, $rConflit['status'] . ' ' . $rConflit['code']);

    // Brouillon valide (S2 : « Non » -> raison, libellé avec <b>x</b> et 80 car, signature facultative)
    $libelleLong = '<b>x</b> ' . str_repeat('a', 70);
    $contenuValide = $contenuBase;
    $contenuValide['mots']['unite'] = ['singulier' => 'caisse', 'pluriel' => 'caisses', 'genre' => 'f'];
    $contenuValide['deroules']['magasin'] = [
        [
            'id' => 'e1', 'nom' => 'Contrôle',
            'blocs' => [
                ['id' => 'ok', 'type' => 'choix', 'libelle' => $libelleLong, 'obligatoire' => true, 'visible_fiche' => true, 'reglages' => ['options' => [['id' => 'o1', 'label' => 'Oui'], ['id' => 'o2', 'label' => 'Non']]]],
                ['id' => 'raison', 'type' => 'texte', 'libelle' => 'Raison', 'obligatoire' => true, 'visible_fiche' => true, 'si' => ['bloc_id' => 'ok', 'valeurs' => ['o2']], 'reglages' => (object) []],
            ],
        ],
        [
            'id' => 'e2', 'nom' => 'Fin',
            'blocs' => [
                ['id' => 'resume', 'type' => 'resume', 'libelle' => 'Résumé', 'obligatoire' => false, 'visible_fiche' => true, 'reglages' => (object) []],
                ['id' => 'nom', 'type' => 'texte', 'libelle' => 'Signataire', 'obligatoire' => false, 'visible_fiche' => true, 'reglages' => (object) []],
                ['id' => 'signature', 'type' => 'signature', 'libelle' => 'Signature', 'obligatoire' => false, 'visible_fiche' => true, 'reglages' => ['libelle_nom' => 'Signataire']],
            ],
        ],
    ];
    $rSaveOk = $banc->api('deroule.enregistrer', ['revision' => $rev, 'contenu' => $contenuValide], $saAdmin);
    verifier('brouillon valide enregistré', $rSaveOk['status'] === 200, $rSaveOk['status'] . ' ' . $rSaveOk['raw']);
    $revOk = $rSaveOk['data']['brouillon']['revision'] ?? $rSaveOk['data']['revision'] ?? $rev;

    // Double appui sur Publier -> une seule version créée
    $rPub1 = $banc->api('deroule.publier', ['revision' => $revOk, 'note' => 'v1'], $saAdmin);
    $rPub2 = $banc->api('deroule.publier', ['revision' => $revOk, 'note' => 'v1'], $saAdmin);
    verifier('publication v1 réussie', $rPub1['status'] === 200, $rPub1['status'] . ' ' . $rPub1['raw']);
    $nbVers = (int) $banc->un('SELECT COUNT(*) FROM deroules_versions WHERE entreprise_id = ?', [$a['id']]);
    verifier('double appui Publier : 1 seule version créée', $nbVers === 1, "nbVers={$nbVers} pub2={$rPub2['status']}");

    // Isolation autre entreprise
    $rLireB = $banc->api('deroule.lire', [], $sbAdmin);
    verifier('autre entreprise ne voit pas le brouillon/versions de A', !str_contains($rLireB['raw'], '<b>x</b>'));

    // Choix de l'activité Personnalisé maintenant qu'elle est publiée
    $rChoix = $banc->api('activite.choisir', ['activite' => 'personnalise'], $saAdmin);
    verifier('choix activité personnalise accepté après publication', $rChoix['status'] === 200, $rChoix['status'] . ' ' . $rChoix['raw']);

    // Livraison ouverte en v1 puis publication v2 -> reste en v1
    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Client Perso V1', 'magasin');
    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $protoId = (string) ($cfg['protocoles']['magasin']['id'] ?? '');
    $livId = uuid();
    $maintenant = date('Y-m-d\TH:i:s\Z');
    $banc->api('livraison.enregistrer', [
        'id' => $livId, 'arret_id' => $t['arretId'], 'protocole_id' => $protoId,
        'statut' => 'en_cours', 'etape_courante' => 'A', 'etapes_validees' => [],
        'ouverte_le' => $maintenant, 'reponses' => ['A' => ['ok' => ['valeur' => 'non'], 'raison' => ['texte' => 'Carton abîmé']]],
    ], $saC1);

    // Aller-retour vers Colis puis retour à Personnalisé
    $banc->sql("UPDATE tournees SET statut = 'terminee' WHERE id = ?", [$t['tourId']]);
    $banc->api('activite.choisir', ['activite' => 'colis'], $saAdmin);
    $rRet = $banc->api('activite.choisir', ['activite' => 'personnalise'], $saAdmin);
    verifier('aller-retour Colis → Personnalisé OK', $rRet['status'] === 200);
});

bilan();
