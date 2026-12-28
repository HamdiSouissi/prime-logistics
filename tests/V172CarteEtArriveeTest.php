<?php
declare(strict_types=1);

/**
 * V1.7.2 — Couleurs uniques des tournées types, `map.infos_jour` (droits + cloisonnement),
 * migration 033 idempotente et annulation d'une arrivée (médias/miniatures/unités/refus).
 * Base de TEST `prime_logistics_test` uniquement.
 */

require_once __DIR__ . '/support/forfaits-env.php';

use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\Livraison\MiniatureMedia;
use PrimeLogistics\Services\SyncService;

// Démarre avant la migration 033 pour tester l'attribution aux tournées existantes + rejeu idempotent.
$banc = new Banc('v172', 8038, [], '033_');

$entA = $banc->entreprise('Entreprise Alpha V172', 'interne', [], ['admin' => 'admin', 'dispatcher' => 'dispatcher', 'chauffeur' => 'chauffeur']);
$entB = $banc->entreprise('Entreprise Beta V172', 'interne', [], ['admin' => 'admin', 'chauffeur' => 'chauffeur']);
$idA = $entA['id'];
$idB = $entB['id'];
$chA = $entA['comptes']['chauffeur']['id'];
$chB = $entB['comptes']['chauffeur']['id'];

section('Migration 033 idempotente et couleurs existantes', static function () use ($banc, $idA, $idB): void {
    $t1 = uuid();
    $t2 = uuid();
    $t3 = uuid();
    $tB = uuid();
    $banc->sql("INSERT INTO tournees_types (id, entreprise_id, nom, cree_le) VALUES (?, ?, ?, '2026-01-01 08:00:00')", [$t1, $idA, 'Nord']);
    $banc->sql("INSERT INTO tournees_types (id, entreprise_id, nom, cree_le) VALUES (?, ?, ?, '2026-01-02 08:00:00')", [$t2, $idA, 'Sud']);
    $banc->sql("INSERT INTO tournees_types (id, entreprise_id, nom, cree_le) VALUES (?, ?, ?, '2026-01-03 08:00:00')", [$t3, $idA, 'Est']);
    $banc->sql("INSERT INTO tournees_types (id, entreprise_id, nom, cree_le) VALUES (?, ?, ?, '2026-01-01 09:00:00')", [$tB, $idB, 'Beta 1']);

    $banc->migrer('033_');
    $c1 = (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$t1]);
    $c2 = (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$t2]);
    $c3 = (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$t3]);
    $cB = (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$tB]);

    verifier('colonne couleur remplie sur toutes les tournées', $c1 !== '' && $c2 !== '' && $c3 !== '' && $cB !== '');
    verifier('3 couleurs distinctes dans entreprise A', count(array_unique([$c1, $c2, $c3])) === 3, "$c1, $c2, $c3");
    verifier('entreprise B repart au début de la palette', $cB === $c1, "c1=$c1, cB=$cB");

    // Rejeu idempotent : ne change aucune couleur déjà attribuée.
    $banc->migrer('033_');
    verifier('rejeu 033 sans erreur ni changement',
        (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$t1]) === $c1
        && (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$t2]) === $c2
        && (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$t3]) === $c3
    );
});

section('30 tournées types : unicité, stabilité, copie', static function () use ($banc, $idA): void {
    $repo = new TourneesTypesRepository($banc->pdo, $idA);
    // 3 déjà présentes + 27 nouvelles = 30 tournées types.
    $ids = [];
    for ($i = 4; $i <= 30; $i++) {
        $id = uuid();
        $repo->create($id, "Tournée Sans Chiffre " . chr(64 + (($i - 1) % 26) + 1) . "_$i");
        $ids[] = $id;
    }
    $toutes = $banc->sql('SELECT id, nom, couleur FROM tournees_types WHERE entreprise_id = ?', [$idA]);
    verifier('30 tournées types présentes', count($toutes) === 30, 'trouvé=' . count($toutes));
    $couleurs = array_map(static fn (array $r): string => (string) $r['couleur'], $toutes);
    $valides = array_filter($couleurs, static fn (string $c): bool => preg_match('/^#[0-9A-F]{6}$/', strtoupper($c)) === 1);
    verifier('toutes au format #RRGGBB', count($valides) === 30);
    verifier('30 couleurs strictement uniques', count(array_unique(array_map('strtoupper', $couleurs))) === 30,
        'uniques=' . count(array_unique(array_map('strtoupper', $couleurs))));

    // Stabilité après renommage, ajout et suppression d'une autre tournée.
    $cibleId = $ids[0];
    $autreId = $ids[1];
    $couleurAvant = (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$cibleId]);
    $repo->rename($cibleId, 'Nom Totalement Renommé ZZZ');
    $copieId = uuid();
    $repo->create($copieId, 'Copie de la cible', false, $couleurAvant);
    $repo->delete($autreId);
    $couleurApres = (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$cibleId]);
    $couleurCopie = (string) $banc->un('SELECT couleur FROM tournees_types WHERE id = ?', [$copieId]);
    verifier('couleur inchangée après renommage/ajout/suppression', $couleurApres === $couleurAvant, "$couleurAvant vs $couleurApres");
    verifier('une copie reçoit une nouvelle couleur distincte', $couleurCopie !== '' && strtoupper($couleurCopie) !== strtoupper($couleurAvant), "$couleurAvant vs $couleurCopie");
});

section('API map.infos_jour : droits et cloisonnement', static function () use ($banc, $entA, $idA, $idB, $chA, $chB): void {
    $date = date('Y-m-d');
    $lieuxA = new LieuxRepository($banc->pdo, $idA);
    $lieuA = $lieuxA->save(['nom' => 'Magasin Alpha', 'adresse' => '1 rue Alpha', 'lat' => 45.75, 'lng' => 4.83, 'type' => 'magasin']);
    $lieuxB = new LieuxRepository($banc->pdo, $idB);
    $lieuB = $lieuxB->save(['nom' => 'Magasin Beta', 'adresse' => '2 rue Beta', 'lat' => 45.76, 'lng' => 4.84, 'type' => 'magasin']);

    $ttA = (string) $banc->un('SELECT id FROM tournees_types WHERE entreprise_id = ? LIMIT 1', [$idA]);
    $ttB = (string) $banc->un('SELECT id FROM tournees_types WHERE entreprise_id = ? LIMIT 1', [$idB]);

    $affA = uuid();
    $affB = uuid();
    $banc->sql("INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, '06:00:00', 'prevue')", [$affA, $idA, $date, $ttA, $chA]);
    $banc->sql("INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, '06:00:00', 'prevue')", [$affB, $idB, $date, $ttB, $chB]);

    $banc->sql("INSERT INTO preparations (id, entreprise_id, affectation_id, lieu_id, date, statut, cagettes) VALUES (?, ?, ?, ?, ?, 'prepare', 14)", [uuid(), $idA, $affA, $lieuA, $date]);
    $banc->sql("INSERT INTO preparations (id, entreprise_id, affectation_id, lieu_id, date, statut, cagettes) VALUES (?, ?, ?, ?, ?, 'prepare', 99)", [uuid(), $idB, $affB, $lieuB, $date]);

    $banc->demarrer();
    $sAdminA = $banc->connexion($entA['comptes']['admin']['email']);
    $sDispA = $banc->connexion($entA['comptes']['dispatcher']['email']);
    $sChauffA = $banc->connexion($entA['comptes']['chauffeur']['email']);

    $rChauff = $banc->api('map.infos_jour', ['date' => $date], $sChauffA);
    verifier('map.infos_jour refusé au chauffeur (403)', $rChauff['status'] === 403, 'status=' . $rChauff['status']);

    $rDisp = $banc->api('map.infos_jour', ['date' => $date], $sDispA);
    verifier('map.infos_jour autorisé au dispatcher (200)', $rDisp['status'] === 200, 'status=' . $rDisp['status']);

    $rAdmin = $banc->api('map.infos_jour', ['date' => $date], $sAdminA);
    verifier('map.infos_jour autorisé à admin (200)', $rAdmin['status'] === 200, 'status=' . $rAdmin['status']);
    verifier('affectation entreprise A présente', isset($rAdmin['data']['affectations_par_type'][$ttA]));
    verifier('affectation entreprise B invisible depuis A', !isset($rAdmin['data']['affectations_par_type'][$ttB]));
    verifier('préparation cagettes A renvoyée (14)', ($rAdmin['data']['preparations_par_lieu'][$lieuA] ?? null) === 14);
    verifier('préparation cagettes B invisible depuis A', !isset($rAdmin['data']['preparations_par_lieu'][$lieuB]));

    // Vérifie aussi que tourtypes.list renvoie `couleur`.
    $rTt = $banc->api('tourtypes.list', [], $sAdminA);
    $premier = $rTt['data']['tourtypes'][0] ?? [];
    verifier('tourtypes.list inclut couleur', isset($premier['couleur']) && preg_match('/^#[0-9A-F]{6}$/i', (string) $premier['couleur']) === 1);
});

section('SyncService annulation arrivée : médias, unités, refus, arrêt inconnu', static function () use ($banc, $idA, $idB, $chA, $chB): void {
    $date = date('Y-m-d');
    $lieuxA = new LieuxRepository($banc->pdo, $idA);
    $lieu1 = $lieuxA->save(['nom' => 'Point Sync 1', 'adresse' => '5 rue Sync', 'lat' => 45.75, 'lng' => 4.83, 'type' => 'magasin']);
    $lieu2 = $lieuxA->save(['nom' => 'Point Sync 2', 'adresse' => '15 rue Fait', 'lat' => 45.76, 'lng' => 4.84, 'type' => 'magasin']);
    $lieu3 = $lieuxA->save(['nom' => 'Point Sync 3', 'adresse' => '25 rue Lock', 'lat' => 45.77, 'lng' => 4.85, 'type' => 'magasin']);

    $sync = new SyncService(
        $banc->pdo,
        $idA,
        new EvenementsRepository($banc->pdo, $idA),
        new TourneesRepository($banc->pdo, $idA),
        new ArretsRepository($banc->pdo, $idA),
        new PausesRepository($banc->pdo, $idA),
        new AffectationsRepository($banc->pdo, $idA),
        $lieuxA,
        new DureesApprises($banc->pdo, $lieuxA, $idA)
    );

    $protoId = uuid();
    $banc->sql("INSERT INTO protocoles (id, entreprise_id, code, version, nom, definition) VALUES (?, ?, 'magasin', 1, 'Proto Test', '{}')", [$protoId, $idA]);

    $tourId = uuid();
    $arret1 = uuid();
    $arretFait = uuid();
    $arretLock = uuid();
    $now = gmdate('Y-m-d\TH:i:s\Z');

    $sync->process(['id' => uuid(), 'type' => 'depart', 'tourId' => $tourId, 'at' => $now], $chA);
    $sync->process(['id' => uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => $arret1, 'at' => $now, 'data' => ['place' => ['id' => $lieu1, 'nom' => 'Point Sync 1', 'adresse' => '5 rue Sync', 'lat' => 45.75, 'lng' => 4.83]]], $chA);
    $sync->process(['id' => uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => $arretFait, 'at' => $now, 'data' => ['place' => ['id' => $lieu2, 'nom' => 'Point Sync 2', 'adresse' => '15 rue Fait', 'lat' => 45.76, 'lng' => 4.84]]], $chA);
    $sync->process(['id' => uuid(), 'type' => 'fin_sur_place', 'tourId' => $tourId, 'stopId' => $arretFait, 'at' => $now, 'data' => ['place' => ['id' => $lieu2, 'nom' => 'Point Sync 2']]], $chA);
    $sync->process(['id' => uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => $arretLock, 'at' => $now, 'data' => ['place' => ['id' => $lieu3, 'nom' => 'Point Sync 3', 'adresse' => '25 rue Lock', 'lat' => 45.77, 'lng' => 4.85]]], $chA);

    // Prépare fichiers réels dans storage/medias : livraison en_cours (1 présent + 1 mini + 1 absent),
    // un fichier hors racine, un média entreprise B, et une livraison verrouillée.
    $racine = MiniatureMedia::racineMedias();
    $dossierA = $racine . '/' . $idA . '/2026-12';
    $dossierB = $racine . '/' . $idB . '/2026-12';
    @mkdir($dossierA, 0750, true);
    @mkdir($dossierB, 0750, true);
    $tmpHors = sys_get_temp_dir() . '/pl-hors-racine-' . uuid() . '.jpg';
    file_put_contents($tmpHors, 'garde-moi');

    $relOk = $idA . '/2026-12/' . uuid() . '.jpg';
    $absOk = $racine . '/' . $relOk;
    $absOkMini = MiniatureMedia::cheminMiniature($absOk);
    file_put_contents($absOk, 'img');
    file_put_contents($absOkMini, 'mini');

    $relAbsent = $idA . '/2026-12/' . uuid() . '.jpg';
    $relB = $idB . '/2026-12/' . uuid() . '.jpg';
    $absB = $racine . '/' . $relB;
    file_put_contents($absB, 'autre-entreprise');

    $relLock = $idA . '/2026-12/' . uuid() . '.jpg';
    $absLock = $racine . '/' . $relLock;
    file_put_contents($absLock, 'verrouille');

    $livEnCours = uuid();
    $banc->sql("INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le) VALUES (?, ?, ?, ?, 1, 'en_cours', 'A', '[]', NOW())", [$livEnCours, $idA, $arret1, $protoId]);
    $banc->sql("INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, pris_le) VALUES (?, ?, ?, 'A', 'photo', 'photo', ?, NOW())", [uuid(), $idA, $livEnCours, $relOk]);
    $banc->sql("INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, pris_le) VALUES (?, ?, ?, 'A', 'photo', 'photo', ?, NOW())", [uuid(), $idA, $livEnCours, $relAbsent]);
    // Tentative de traversée de chemin hors storage/medias.
    $banc->sql("INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, pris_le) VALUES (?, ?, ?, 'A', 'photo', 'photo', ?, NOW())", [uuid(), $idA, $livEnCours, '../../' . basename($tmpHors)]);
    // Média d'une autre entreprise rattaché par erreur au même livraison_id.
    $banc->sql("INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, pris_le) VALUES (?, ?, ?, 'A', 'photo', 'photo', ?, NOW())", [uuid(), $idB, $livEnCours, $relB]);

    // Unité scannée sur arret1 à rétablir.
    $uniteId = uuid();
    $banc->sql("INSERT INTO unites (id, entreprise_id, code, lieu_id, tournee_id, arret_id, date, sens, statut) VALUES (?, ?, 'U-V172-1', ?, ?, ?, ?, 'livraison', 'livre')", [$uniteId, $idA, $lieu1, $tourId, $arret1, $date]);

    // Livraison verrouillée.
    $livLock = uuid();
    $banc->sql("INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le) VALUES (?, ?, ?, ?, 1, 'verrouillee', 'A', '[]', NOW())", [$livLock, $idA, $arretLock, $protoId]);
    $banc->sql("INSERT INTO medias (id, entreprise_id, livraison_id, etape, action, type, chemin, pris_le) VALUES (?, ?, ?, 'A', 'photo', 'photo', ?, NOW())", [uuid(), $idA, $livLock, $relLock]);

    // 1. Annulation d'une arrivée en_cours : nettoie tout proprement.
    $resOk = $sync->process(['id' => uuid(), 'type' => 'annulation', 'tourId' => $tourId, 'stopId' => $arret1, 'at' => $now, 'data' => ['de' => 'arrivee']], $chA);
    verifier('annulation arrivée en_cours → recu', $resOk === 'recu', 'res=' . $resOk);
    verifier('arrivee_reelle remise à null', $banc->un('SELECT arrivee_reelle FROM arrets WHERE id = ?', [$arret1]) === null);
    verifier('livraison en_cours supprimée', (int) $banc->un('SELECT COUNT(*) FROM livraisons WHERE id = ?', [$livEnCours]) === 0);
    verifier('lignes medias entreprise A supprimées', (int) $banc->un('SELECT COUNT(*) FROM medias WHERE entreprise_id = ? AND livraison_id = ?', [$idA, $livEnCours]) === 0);
    verifier('fichier original supprimé sur disque', !is_file($absOk));
    verifier('miniature supprimée sur disque', !is_file($absOkMini));
    verifier('fichier hors racine jamais supprimé', is_file($tmpHors));
    verifier('média entreprise B jamais supprimé', is_file($absB));
    verifier('unité rétablie à charge', (string) $banc->un('SELECT statut FROM unites WHERE id = ?', [$uniteId]) === 'charge');

    // 2. Refus sur arrêt terminé.
    $resFait = $sync->process(['id' => uuid(), 'type' => 'annulation', 'tourId' => $tourId, 'stopId' => $arretFait, 'at' => $now, 'data' => ['de' => 'arrivee']], $chA);
    verifier('annulation sur arrêt fait → refuse', $resFait === 'refuse', 'res=' . $resFait);

    // 3. Refus sur livraison verrouillée (média intact).
    $resLock = $sync->process(['id' => uuid(), 'type' => 'annulation', 'tourId' => $tourId, 'stopId' => $arretLock, 'at' => $now, 'data' => ['de' => 'arrivee']], $chA);
    verifier('annulation sur livraison verrouillée → refuse', $resLock === 'refuse', 'res=' . $resLock);
    verifier('fichier livraison verrouillée conservé', is_file($absLock));

    // 4. Arrêt inconnu du serveur (point ajouté hors ligne) : recu sans blocage.
    $resInconnu = $sync->process(['id' => uuid(), 'type' => 'annulation', 'tourId' => $tourId, 'stopId' => uuid(), 'at' => $now, 'data' => ['de' => 'arrivee']], $chA);
    verifier('annulation sur arrêt inconnu → recu (pas de blocage)', $resInconnu === 'recu', 'res=' . $resInconnu);

    // 5. Annuler après « Terminé » : remet réellement statut=prevu et les colonnes fin_* / duree_s à NULL.
    $arretDoneAnnul = uuid();
    $lieu4 = $lieuxA->save(['nom' => 'Point Done Annul', 'adresse' => '30 rue Done', 'lat' => 45.78, 'lng' => 4.86, 'type' => 'magasin']);
    $sync->process(['id' => uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => $arretDoneAnnul, 'at' => $now, 'data' => ['place' => ['id' => $lieu4, 'nom' => 'Point Done Annul', 'lat' => 45.78, 'lng' => 4.86]]], $chA);
    $sync->process(['id' => uuid(), 'type' => 'fin_sur_place', 'tourId' => $tourId, 'stopId' => $arretDoneAnnul, 'at' => $now, 'lat' => 45.78, 'lng' => 4.86, 'data' => ['place' => ['id' => $lieu4, 'nom' => 'Point Done Annul'], 'duree_s' => 120]], $chA);
    $resAnnulDone = $sync->process(['id' => uuid(), 'type' => 'annulation', 'tourId' => $tourId, 'stopId' => $arretDoneAnnul, 'at' => $now, 'data' => ['de' => 'fin_sur_place']], $chA);
    $rowDone = $banc->sql('SELECT statut, fin_sur_place, fin_lat, fin_lng, duree_s FROM arrets WHERE id = ?', [$arretDoneAnnul])[0] ?? [];
    verifier('annulation après Terminé → recu et remis à faire en base',
        $resAnnulDone === 'recu'
        && ($rowDone['statut'] ?? '') === 'prevu'
        && $rowDone['fin_sur_place'] === null
        && $rowDone['fin_lat'] === null
        && $rowDone['fin_lng'] === null
        && $rowDone['duree_s'] === null,
        json_encode($rowDone));

    // 6. Annuler après « Échec » : remet réellement statut=prevu, motif_echec=NULL et rétablit l'unité à charge.
    $arretFailAnnul = uuid();
    $lieu5 = $lieuxA->save(['nom' => 'Point Fail Annul', 'adresse' => '40 rue Fail', 'lat' => 45.79, 'lng' => 4.87, 'type' => 'magasin']);
    $sync->process(['id' => uuid(), 'type' => 'arrivee', 'tourId' => $tourId, 'stopId' => $arretFailAnnul, 'at' => $now, 'data' => ['place' => ['id' => $lieu5, 'nom' => 'Point Fail Annul', 'lat' => 45.79, 'lng' => 4.87]]], $chA);
    $uniteFailId = uuid();
    $banc->sql("INSERT INTO unites (id, entreprise_id, code, lieu_id, tournee_id, arret_id, date, sens, statut) VALUES (?, ?, 'U-V172-FAIL', ?, ?, ?, ?, 'livraison', 'charge')", [$uniteFailId, $idA, $lieu5, $tourId, $arretFailAnnul, $date]);
    $sync->process(['id' => uuid(), 'type' => 'echec', 'tourId' => $tourId, 'stopId' => $arretFailAnnul, 'at' => $now, 'data' => ['place' => ['id' => $lieu5, 'nom' => 'Point Fail Annul'], 'motif' => 'Client absent']], $chA);
    $resAnnulFail = $sync->process(['id' => uuid(), 'type' => 'annulation', 'tourId' => $tourId, 'stopId' => $arretFailAnnul, 'at' => $now, 'data' => ['de' => 'echec']], $chA);
    $rowFail = $banc->sql('SELECT statut, motif_echec, fin_sur_place FROM arrets WHERE id = ?', [$arretFailAnnul])[0] ?? [];
    verifier('annulation après Échec → recu, remis à faire et unité rétablie',
        $resAnnulFail === 'recu'
        && ($rowFail['statut'] ?? '') === 'prevu'
        && $rowFail['motif_echec'] === null
        && $rowFail['fin_sur_place'] === null
        && (string) $banc->un('SELECT statut FROM unites WHERE id = ?', [$uniteFailId]) === 'charge',
        json_encode($rowFail));

    // Nettoyage des fichiers temporaires de test.
    foreach ([$absB, $absLock, $tmpHors] as $f) {
        if (is_file($f)) {
            @unlink($f);
        }
    }
    @rmdir($dossierA);
    @rmdir($racine . '/' . $idA);
    @rmdir($dossierB);
    @rmdir($racine . '/' . $idB);
});

bilan();
