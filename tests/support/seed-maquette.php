<?php
declare(strict_types=1);

/**
 * Données de démonstration proches de la maquette validée (docs/maquettes/mobile-dispatcher/).
 * Sert aux captures et à la comparaison visuelle avec les images de référence.
 *
 * Usage : php tests/support/seed-maquette.php <nom_de_base>
 * La base doit exister et être migrée (scripts/migrate.php). Elle est VIDÉE puis remplie.
 * Ne jamais lancer sur la base de production. Identifiants MySQL lus dans config/config.php (jamais affichés).
 * Mot de passe de tous les comptes : Demo2026!
 */
$base = $argv[1] ?? '';
if ($base === '' || preg_match('/^[A-Za-z0-9_]+$/', $base) !== 1) {
    fwrite(STDERR, "Usage : php tests/support/seed-maquette.php <nom_de_base>\n");
    exit(1);
}
$config = require __DIR__ . '/../../config/config.php';
$db = $config['db'] ?? [];
$pdo = new PDO(
    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306), $base),
    (string) ($db['user'] ?? 'root'),
    (string) ($db['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
date_default_timezone_set('Europe/Paris');
$pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
foreach (['pauses', 'arrets', 'evenements', 'tournees', 'affectations', 'tournees_types_lieux', 'tournees_types', 'lieux', 'sessions', 'tentatives_connexion', 'utilisateurs', 'entreprises'] as $table) {
    $pdo->exec("DELETE FROM {$table}");
}
$pdo->exec('SET FOREIGN_KEY_CHECKS = 1');

$uuid = static fn (): string => sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x', random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));
$now = date('Y-m-d H:i:s');
$E = $uuid();
$pdo->prepare('INSERT INTO entreprises (id,nom,depot_label,depot_lat,depot_lng,retour_depot_defaut,duree_magasin_min,duree_boutique_min,heure_depart_habituelle,cree_le,mis_a_jour_le)
    VALUES (?,?,?,?,?,1,20,5,?,?,?)')->execute([$E, 'Prime Transport', '24 Rue Paul Cazeneuve, 69008 Lyon', 45.7390, 4.8700, '05:00:00', $now, $now]);

$hash = password_hash('Demo2026!', PASSWORD_DEFAULT);
$user = static function (string $nom, string $email, string $role, ?string $tel = null, ?string $vu = null, bool $invite = false) use ($pdo, $E, $uuid, $now, $hash): string {
    $id = $uuid();
    $pdo->prepare('INSERT INTO utilisateurs (id,entreprise_id,nom,email,telephone,password_hash,role,actif,doit_changer_mdp,derniere_connexion,cree_le,mis_a_jour_le) VALUES (?,?,?,?,?,?,?,1,?,?,?,?)')
        ->execute([$id, $E, $nom, $email, $tel, $hash, $role, $invite ? 1 : 0, $vu, $now, $now]);

    return $id;
};
$minutes = static fn (int $m): string => date('Y-m-d H:i:s', time() - $m * 60);
$user('Hamdi S.', 'hamdi@prime-logistics.fr', 'admin', null, $now);
$karim = $user('Karim B.', 'karim@prime-logistics.fr', 'chauffeur', '06 12 34 56 78', $minutes(5));
$sofiane = $user('Sofiane M.', 'sofiane@prime-logistics.fr', 'chauffeur', '06 22 33 44 55', $minutes(12));
$yanis = $user('Yanis L.', 'yanis@prime-logistics.fr', 'chauffeur', null, $minutes(60 * 20));
$mehdi = $user('Mehdi R.', 'mehdi@prime-logistics.fr', 'chauffeur', null, $minutes(60));
$user('Lina D.', 'lina@prime-logistics.fr', 'dispatcher', null, $minutes(60 * 22));
$user('Nadia K.', 'nadia.k@prime-logistics.fr', 'chauffeur', null, null, true);

// 48 points de livraison autour de Lyon (magasins ~2/3, boutiques ~1/3).
$enseignes = [['carrefour-city', 'Carrefour City'], ['franprix', 'Franprix'], ['monoprix', 'Monoprix'], ['intermarche', 'Intermarché'], ['g20', 'G20'], ['auchan', 'Auchan']];
$quartiers = ['Monplaisir', 'Gerland', 'Jean Macé', 'Saxe-Gambetta', 'Part-Dieu', 'Brotteaux', 'Bellecour', 'Croix-Rousse', 'Vaise', 'Confluence', 'Guillotière', 'Grange Blanche', 'Mermoz', 'Villette', 'Foch', 'Terreaux'];
$boutiques = ['Cafétéria Hôpital Herriot', 'Boulangerie du Parc', 'Restaurant Le Passage', 'Café des Halles', 'Brasserie Georges', 'Cantine Mermoz', 'Café Bellecour', 'Boulangerie Saxe'];
$lieux = [];
for ($i = 0; $i < 48; $i++) {
    $estBoutique = $i % 3 === 2;
    $quartier = $quartiers[$i % count($quartiers)];
    if ($estBoutique) {
        $nom = $boutiques[intdiv($i, 3) % count($boutiques)] . ($i >= 24 ? ' ' . $quartier : '');
        $type = 'boutique';
        $enseigne = null;
    } else {
        [$enseigne, $label] = $enseignes[$i % count($enseignes)];
        $nom = $label . ' · ' . $quartier;
        $type = 'magasin';
    }
    $id = $uuid();
    $lat = 45.735 + (($i * 37) % 60) / 1000;
    $lng = 4.815 + (($i * 53) % 70) / 1000;
    $creneauFin = $i % 5 === 0 ? '10:00:00' : null;
    $pdo->prepare('INSERT INTO lieux (id,entreprise_id,nom,adresse,lat,lng,type,enseigne,creneau_fin,favori,cree_le,mis_a_jour_le) VALUES (?,?,?,?,?,?,?,?,?,0,?,?)')
        ->execute([$id, $E, mb_substr($nom, 0, 60), ($i + 3) . ' rue ' . $quartier . ', 6900' . (1 + $i % 9) . ' Lyon', $lat, $lng, $type, $enseigne, $creneauFin, $now, $now]);
    $lieux[] = $id;
}

// Tournées types 1 à 5 : 12, 10, 11, 8 et 9 points (comme la maquette).
$types = [];
$offset = 0;
foreach (['Tournée 1' => 12, 'Tournée 2' => 10, 'Tournée 3' => 11, 'Tournée 4' => 8, 'Tournée 5' => 9] as $nom => $nb) {
    $id = $uuid();
    $pdo->prepare('INSERT INTO tournees_types (id,entreprise_id,nom,cree_le,mis_a_jour_le) VALUES (?,?,?,?,?)')->execute([$id, $E, $nom, $now, $now]);
    for ($p = 0; $p < $nb; $p++) {
        $archive = ($nom === 'Tournée 1' && $p === 7) ? 1 : 0; // un point « pas cette semaine »
        $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id,lieu_id,position,archive) VALUES (?,?,?,?)')->execute([$id, $lieux[($offset + $p) % 48], $p, $archive]);
    }
    $offset += $nb - 2;
    $types[$nom] = $id;
}

// Planning de la semaine en cours (lundi → samedi) : un conflit garanti sur le jour de référence, T5 sans chauffeur.
$aujourdhui = new DateTimeImmutable('today');
$dow = (int) $aujourdhui->format('N'); // 1=Lun .. 7=Dim
$lundi = $aujourdhui->modify('-' . ($dow - 1) . ' days');
$jourConflit = $dow === 6 ? $lundi->modify('+5 days') : $lundi->modify('+4 days');
$jourConflitIso = $jourConflit->format('Y-m-d');

$affecter = static function (DateTimeImmutable $jour, string $type, string $chauffeur, string $depart, string $statut = 'prevue') use ($pdo, $E, $uuid, $types, $now): string {
    $id = $uuid();
    $pdo->prepare('INSERT INTO affectations (id,entreprise_id,date,tournee_type_id,chauffeur_id,depart_prevu,statut,cree_le,mis_a_jour_le) VALUES (?,?,?,?,?,?,?,?,?)')
        ->execute([$id, $E, $jour->format('Y-m-d'), $types[$type], $chauffeur, $depart, $statut, $now, $now]);

    return $id;
};
for ($d = 0; $d < 6; $d++) {
    $jour = $lundi->modify("+{$d} days");
    $jourIso = $jour->format('Y-m-d');
    $estConflit = $jourIso === $jourConflitIso;
    $affecter($jour, 'Tournée 2', $sofiane, '05:00:00');
    if ($d % 2 === 0 || $estConflit) {
        $affecter($jour, 'Tournée 1', $karim, '05:00:00');
    }
    if ($d < 5 || $estConflit) {
        $affecter($jour, 'Tournée 4', $yanis, '05:30:00');
    }
    if ($estConflit) {
        $affecter($jour, 'Tournée 3', $karim, '06:00:00'); // conflit : Karim a déjà la Tournée 1 ce jour-là
    }
}

// Historique des 3 semaines précédentes (jours habituels + chauffeurs habituels pour tourtypes.stats).
for ($w = 1; $w <= 3; $w++) {
    $lundiPasse = $lundi->modify('-' . ($w * 7) . ' days');
    for ($d = 0; $d < 6; $d++) {
        $jour = $lundiPasse->modify("+{$d} days");
        $affecter($jour, 'Tournée 2', $sofiane, '05:00:00', 'terminee');
        if ($d % 2 === 0) {
            $affecter($jour, 'Tournée 1', $karim, '05:00:00', 'terminee');
            $affecter($jour, 'Tournée 5', $mehdi, '05:00:00', 'terminee');
        }
        if ($d === 1 || $d === 3) {
            $affecter($jour, 'Tournée 3', $karim, '06:00:00', 'terminee');
        }
        if ($d < 5) {
            $affecter($jour, 'Tournée 4', $yanis, '05:30:00', 'terminee');
        }
    }
}

// Tournées réelles terminées passées (estimation de durée par historique dans tourtypes.stats).
$tourneeTerminee = static function (string $type, string $chauffeur, DateTimeImmutable $jour, int $dureeS) use ($pdo, $E, $uuid, $types, $now): void {
    $depart = $jour->setTime(5, 0, 0);
    $fin = $depart->modify("+{$dureeS} seconds");
    $pdo->prepare('INSERT INTO tournees (id,entreprise_id,chauffeur_id,tournee_type_id,tournee_type_nom,date,depart_prevu,depart_reel,fin_reelle,retour_depot,duree_prevue_s,conduite_s,sur_place_s,cree_le,mis_a_jour_le)
        VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?,?,?)')
        ->execute([
            $uuid(), $E, $chauffeur, $types[$type], $type, $jour->format('Y-m-d'),
            '05:00:00', $depart->format('Y-m-d H:i:s'), $fin->format('Y-m-d H:i:s'),
            $dureeS, (int) round($dureeS * 0.4), (int) round($dureeS * 0.6), $now, $now,
        ]);
};
foreach ([1, 2] as $semaine) {
    $baseJour = $lundi->modify('-' . ($semaine * 7) . ' days');
    $tourneeTerminee('Tournée 1', $karim, $baseJour, 20400); // 5 h 40
    $tourneeTerminee('Tournée 2', $sofiane, $baseJour->modify('+1 day'), 17700); // 4 h 55
    $tourneeTerminee('Tournée 4', $yanis, $baseJour->modify('+2 days'), 13800); // 3 h 50
    $tourneeTerminee('Tournée 5', $mehdi, $baseJour->modify('+4 days'), 15000); // 4 h 10
}

// Tournées du jour pour « En direct » : T1 en retard (Karim), T2 à l'heure avec 1 échec (Sofiane), T5 en pause (Mehdi).
$tournee = static function (string $type, string $chauffeur, int $departIlYaMin, int $faits, int $echecs, int $retardMin, ?int $pauseDepuisMin) use ($pdo, $E, $uuid, $types, $lieux, $now): void {
    $T = $uuid();
    $depart = time() - $departIlYaMin * 60;
    $nb = ['Tournée 1' => 12, 'Tournée 2' => 10, 'Tournée 5' => 9][$type];
    $duree = $nb * 28 * 60;
    $pdo->prepare('INSERT INTO tournees (id,entreprise_id,chauffeur_id,tournee_type_id,tournee_type_nom,date,depart_prevu,depart_reel,retour_depot,duree_prevue_s,distance_prevue_m,fin_prevue,derniere_lat,derniere_lng,derniere_position_le,cree_le,mis_a_jour_le)
        VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?)')
        ->execute([$T, $E, $chauffeur, $types[$type], $type, date('Y-m-d'), date('H:i:00', $depart), date('Y-m-d H:i:s', $depart), $duree, $nb * 1900,
            date('Y-m-d H:i:s', $depart + $duree + $retardMin * 60), 45.75 + random_int(0, 30) / 1000, 4.83 + random_int(0, 30) / 1000, date('Y-m-d H:i:s', time() - 40), $now, $now]);
    $liens = $pdo->prepare('SELECT lieu_id FROM tournees_types_lieux WHERE tournee_type_id = ? ORDER BY position');
    $liens->execute([$types[$type]]);
    foreach ($liens->fetchAll(PDO::FETCH_COLUMN) as $p => $lieu) {
        $statut = $p < $faits ? 'fait' : ($p < $faits + $echecs ? 'echec' : 'prevu');
        $prevue = $depart + ($p + 1) * 28 * 60;
        $pdo->prepare('INSERT INTO arrets (id,entreprise_id,tournee_id,lieu_id,position,statut,arrivee_prevue,arrivee_reelle,fin_sur_place,motif_echec,cree_le) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$uuid(), $E, $T, $lieu, $p, $statut, date('Y-m-d H:i:s', $prevue), $statut !== 'prevu' ? date('Y-m-d H:i:s', $prevue + $retardMin * 60) : null,
                $statut === 'fait' ? date('Y-m-d H:i:s', $prevue + $retardMin * 60 + 1200) : null, $statut === 'echec' ? 'Absent' : null, $now]);
    }
    if ($pauseDepuisMin !== null) {
        $pdo->prepare('INSERT INTO pauses (id,entreprise_id,tournee_id,debut,motif,cree_le) VALUES (?,?,?,?,?,?)')
            ->execute([$uuid(), $E, $T, date('Y-m-d H:i:s', time() - $pauseDepuisMin * 60), 'Déjeuner', $now]);
    }
};
$tournee('Tournée 1', $karim, 200, 8, 0, 12, null);
$tournee('Tournée 2', $sofiane, 180, 5, 1, 0, null);
$tournee('Tournée 5', $mehdi, 150, 4, 0, -6, 14);

echo "Base {$base} remplie : 7 comptes (mot de passe Demo2026!), 48 points, 5 tournées types, planning de la semaine, 3 tournées en cours.\n";
