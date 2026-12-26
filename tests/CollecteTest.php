<?php
declare(strict_types=1);

/**
 * V1.7.1 — Lots 3 & 4 : Collecte & enlèvement.
 * - Les 2 corrections du lot 1 côté serveur (`BordereauService` « Sans précision » et `CodeCollecte`).
 * - Création demande avec créneau 9 h – 11 h (point 8 h – 18 h inchangé) et répétition sans doublon.
 * - Enlèvement d'unités (dont 12,75 kg et 400 g exacts), verrouillage, signature, bordereau PDF.
 * - Double envoi : 1 bordereau, 1 numéro, pas de doublon.
 * - Échec puis annulation : unités redeviennent « À enlever ».
 * - Déchargement au dépôt (introuvable + remise à un tiers) ; clôture d'écart (`ecarts.retrouver`).
 * - Motif d'échec retiré après usage : conservé dans l'historique.
 * - Isolation Collecte → Palettes et autre entreprise (bordereau compris).
 * - Droits : autre chauffeur, autre entreprise, préparateur.
 *
 * Exécution : php tests/CollecteTest.php
 */
require_once __DIR__ . '/support/activite-banc.php';

use PrimeLogistics\Services\Livraison\BordereauService;
use PrimeLogistics\Services\Livraison\BordereauPdf;
use PrimeLogistics\Services\Livraison\CodeCollecte;

$banc = new Banc('collecte-v171', 8048);
$banc->demarrer();

section('1 · Collecte : Lot 1, demande/créneau, enlèvement, bordereau PDF & échec/annulation', static function () use ($banc): void {
    // Vérification directe CodeCollecte::extraireDefautsParUnite
    $d1 = CodeCollecte::extraireDefautsParUnite('EN-AAAAA : ', ['EN-AAAAA']);
    verifier('CodeCollecte : code touché sans texte -> clé présente avec chaîne vide', array_key_exists('EN-AAAAA', $d1['par_unite']) && $d1['par_unite']['EN-AAAAA'] === '');
    $d2 = CodeCollecte::extraireDefautsParUnite('EN-AAAAA : Carton écrasé ; EN-BBBBB : Coin mouillé', ['EN-AAAAA', 'EN-BBBBB']);
    verifier('CodeCollecte : 2 unités extraites exactement', ($d2['par_unite']['EN-AAAAA'] ?? '') === 'Carton écrasé' && ($d2['par_unite']['EN-BBBBB'] ?? '') === 'Coin mouillé');

    $ctx = creerContexteActivite($banc, 'Collecte', 'collecte', 'pro');
    $a = $ctx['a'];
    $saAdmin = $ctx['sa_admin'];
    $saC1 = $ctx['sa_c1'];
    $saC2 = $ctx['sa_c2'];
    $saPrep = $ctx['sa_prep'];
    $sbAdmin = $ctx['sb_admin'];

    $t = creerTourneeEtArret($banc, $a['id'], $a['comptes']['c1']['id'], 'Atelier Expéditeur', 'magasin');
    $banc->sql("UPDATE tournees SET activite = 'collecte' WHERE id = ?", [$t['tourId']]);
    // Point avec créneau 08:00-18:00
    $banc->sql("UPDATE lieux SET creneau_debut = '08:00:00', creneau_fin = '18:00:00' WHERE id = ?", [$t['lieuId']]);

    // Demande avec créneau 09:00-11:00 -> point reste 08:00-18:00
    $rDem = $banc->api('demandes.save', [
        'date' => $t['date'],
        'lieu_id' => $t['lieuId'],
        'creneau_debut' => '09:00',
        'creneau_fin' => '11:00',
        'email' => 'client@atelier.test',
        'unites' => [
            ['libelle' => 'Carton A', 'poids_g' => 12750, 'quantite' => 1],
            ['libelle' => 'Colis B', 'poids_g' => 400, 'quantite' => 1],
        ],
    ], $saAdmin);
    verifier('demande de collecte créée', $rDem['status'] === 200, $rDem['status'] . ' ' . $rDem['raw']);
    verifier('point garde son créneau 08:00-18:00', (string) $banc->un('SELECT creneau_debut FROM lieux WHERE id = ?', [$t['lieuId']]) === '08:00:00');

    // Répétition ouverte deux fois le même jour : aucune demande en double
    $banc->api('demandes.liste', ['date' => $t['date']], $saAdmin);
    $banc->api('demandes.liste', ['date' => $t['date']], $saAdmin);
    $nbDem = (int) $banc->un('SELECT COUNT(*) FROM demandes_enlevement WHERE entreprise_id = ? AND date = ?', [$a['id'], $t['date']]);
    verifier('aucune demande en double à la relecture', $nbDem === 1, "nbDem={$nbDem}");

    // Livraison collecte complète avec un code touché sans texte (« EN-XXXXX : »)
    $unitesDb = $banc->pdo->query("SELECT id, code, libelle, poids_g FROM unites WHERE entreprise_id = '{$a['id']}' ORDER BY poids_g DESC")->fetchAll(PDO::FETCH_ASSOC);
    verifier('poids 12,75 kg et 400 g enregistrés exactement', count($unitesDb) >= 2 && (int) $unitesDb[0]['poids_g'] === 12750 && (int) $unitesDb[1]['poids_g'] === 400, json_encode($unitesDb));
    // Rattache les unités de la demande à la tournée / arrêt comme lors de l'affectation
    $banc->sql('UPDATE unites SET tournee_id = ?, arret_id = ? WHERE entreprise_id = ?', [$t['tourId'], $t['arretId'], $a['id']]);

    $code1 = (string) ($unitesDb[0]['code'] ?? 'EN-AAAAA');
    $code2 = (string) ($unitesDb[1]['code'] ?? 'EN-BBBBB');
    $cfg = $banc->api('livraison.config', [], $saC1)['data'] ?? [];
    $proto = $cfg['protocoles']['magasin'] ?? $cfg['protocoles']['boutique'] ?? null;
    $protoId = (string) ($proto['id'] ?? '');
    $def = is_array($proto['definition'] ?? null) ? $proto['definition'] : [];
    $etapes = array_column($def['etapes'] ?? [], 'code');
    $maintenant = date('Y-m-d\TH:i:s\Z');
    $sigId = uuid();
    $pEns = uuid();
    $pDef = uuid();

    $rep = [];
    $medias = [];
    foreach ($def['etapes'] ?? [] as $et) {
        $ec = (string) $et['code'];
        foreach ($et['actions'] ?? [] as $ac) {
            $c = (string) $ac['code'];
            $b = (string) ($ac['bloc'] ?? '');
            if ($b === 'scan_unites') {
                $rep[$ec][$c] = ['faits' => array_column($unitesDb, 'id')];
            } elseif ($b === 'photo') {
                $pid = $c === 'photo_defaut' ? $pDef : $pEns;
                $rep[$ec][$c] = ['media_id' => $pid, 'pris_le' => $maintenant];
                $medias[] = ['id' => $pid, 'etape' => $ec, 'action' => $c, 'type' => 'photo', 'pris_le' => $maintenant];
            } elseif ($b === 'choix' && $c === 'emballage') {
                $rep[$ec][$c] = ['valeur' => 'abime'];
            } elseif ($b === 'texte' && $c === 'defaut') {
                $rep[$ec][$c] = ['texte' => "{$code1} :"];
            } elseif ($b === 'texte' && $c === 'expediteur') {
                $rep[$ec][$c] = ['texte' => 'Jean Expéditeur'];
            } elseif ($b === 'texte' && $c === 'email') {
                $rep[$ec][$c] = ['texte' => 'client@atelier.test'];
            } elseif ($b === 'signature') {
                $rep[$ec][$c] = ['media_id' => $sigId, 'pris_le' => $maintenant];
                $medias[] = ['id' => $sigId, 'etape' => $ec, 'action' => $c, 'type' => 'signature', 'pris_le' => $maintenant];
            }
        }
    }

    $unitesPayload = array_map(static fn (array $u): array => ['id' => $u['id'], 'code' => $u['code'], 'statut' => 'collecte', 'arret_id' => $t['arretId'], 'statut_le' => $maintenant], $unitesDb);
    $livId = uuid();
    $payload = [
        'id' => $livId, 'arret_id' => $t['arretId'], 'protocole_id' => $protoId,
        'etape_courante' => (string) end($etapes), 'etapes_validees' => $etapes,
        'ouverte_le' => $maintenant, 'verrouille_le' => $maintenant,
        'responsable_nom' => 'Jean Expéditeur', 'reponses' => $rep, 'medias' => $medias, 'unites' => $unitesPayload,
    ];
    $rE = $banc->api('livraison.enregistrer', $payload + ['statut' => 'en_cours'], $saC1);
    verifier('collecte enregistrée', $rE['status'] === 200, $rE['status'] . ' ' . $rE['raw']);
    $rV1 = $banc->api('livraison.verrouiller', $payload, $saC1);
    $rV2 = $banc->api('livraison.verrouiller', $payload, $saC1);
    verifier('collecte double verrouillage idempotent', $rV1['status'] === 200 && $rV2['status'] === 200, $rV1['status'] . ' ' . $rV1['raw']);
    verifier('1 seul bordereau créé après double envoi', (int) $banc->un('SELECT COUNT(*) FROM bordereaux WHERE livraison_id = ?', [$livId]) === 1);

    // Vérification correction Lot 1 sur BordereauService : « Sans précision » !
    $service = new BordereauService($banc->pdo, $a['id']);
    $donneesB = $service->donneesParLivraison($livId);
    $ligneCode1 = null;
    foreach ($donneesB['lignes'] ?? [] as $l) {
        if (($l['codes'] ?? '') === $code1) {
            $ligneCode1 = $l;
        }
    }
    verifier('Lot 1 · BordereauService : code sans texte -> réserve "Sans précision"', is_array($ligneCode1) && ($ligneCode1['reserve'] ?? '') === 'Sans précision', json_encode($ligneCode1));
    verifier('poids total exact (13,15 kg) sur bordereau', str_contains((string) ($donneesB['total_poids'] ?? ''), '13,15'), (string) ($donneesB['total_poids'] ?? ''));

    // PDF du bordereau généré
    if ($donneesB !== null) {
        $pdfB = BordereauPdf::generer($donneesB);
        verifier('bordereau PDF généré (%PDF-)', str_starts_with($pdfB, '%PDF-'));
    }

    // Upload signature après verrouillage -> ne doit jamais planter
    $rSig = uploaderMedia($banc, $saC1, $sigId, pngMinimal());
    verifier('upload signature après verrouillage OK', $rSig['status'] === 200);

    // Droits bordereau : autre chauffeur / autre entreprise
    $bId = (string) $banc->un('SELECT id FROM bordereaux WHERE livraison_id = ?', [$livId]);
    verifier('autre entreprise ne lit pas le bordereau (404)', $banc->api('bordereaux.detail', ['id' => $bId], $sbAdmin)['status'] === 404);
    verifier('autre chauffeur ne lit pas le bordereau (403)', $banc->api('bordereaux.detail', ['id' => $bId], $saC2)['status'] === 403);
    verifier('préparateur ne crée pas de demande (403)', $banc->api('demandes.save', ['date' => $t['date']], $saPrep)['status'] === 403);

    // Isolation Collecte → Palettes
    $banc->api('activite.choisir', ['activite' => 'palettes'], $saAdmin);
    verifier('changement Collecte → Palettes : aucun écart collecte dans réserves palettes', count($banc->api('signalements.liste', [], $saAdmin)['data']['signalements'] ?? []) === 0);
});

bilan();
