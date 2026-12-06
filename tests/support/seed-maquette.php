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

// 48 points de livraison répartis à Lyon en 5 boucles réalistes autour du dépôt (45.7390, 4.8700).
$depotLat = 45.7390;
$depotLng = 4.8700;
$pointsDef = [
    // Tournée 1 (12 pts, boucle Nord-Ouest / Centre : indices 0..11)
    ['Carrefour City · Sans Souci', '18 av. des Frères Lumière, 69008 Lyon', 45.7405, 4.8540, 'magasin', 'carrefour-city', '10:00:00'],
    ['Monoprix · Jean Macé', '42 av. Jean Jaurès, 69007 Lyon', 45.7425, 4.8380, 'magasin', 'monoprix', null],
    ['Boulangerie du Pont', '14 rue de la Guillotière, 69007 Lyon', 45.7455, 4.8235, 'boutique', null, null],
    ['Franprix · Perrache', '22 cours Verdun, 69002 Lyon', 45.7490, 4.8125, 'magasin', 'franprix', null],
    ['Intermarché · Vieux Lyon', '6 rue Saint-Jean, 69005 Lyon', 45.7530, 4.8100, 'magasin', 'intermarche', '10:00:00'],
    ['Café des Terreaux', '11 place des Terreaux, 69001 Lyon', 45.7565, 4.8185, 'boutique', null, null],
    ['G20 · Croix-Rousse', '54 Grande Rue de la Croix-Rousse, 69004 Lyon', 45.7580, 4.8310, 'magasin', 'g20', null],
    ['Le Comptoir du Rhône', '38 bd de la Croix-Rousse, 69004 Lyon', 45.7595, 4.8435, 'boutique', null, null],
    ['Carrefour City · Brotteaux', '9 bd des Brotteaux, 69006 Lyon', 45.7565, 4.8565, 'magasin', 'carrefour-city', '10:00:00'],
    ['Auchan · Part-Dieu', '30 rue Servient, 69003 Lyon', 45.7530, 4.8675, 'magasin', 'auchan', null],
    ['Cafétéria Part-Dieu', '15 rue de la Villette, 69003 Lyon', 45.7485, 4.8735, 'boutique', null, null],
    ['Franprix · Monplaisir', '112 av. des Frères Lumière, 69008 Lyon', 45.7435, 4.8730, 'magasin', 'franprix', null],
    // Tournée 2 (10 pts, boucle Nord-Est / Villeurbanne-Bron : indices 12..21)
    ['Intermarché · Montchat', '48 cours Docteur Long, 69003 Lyon', 45.7430, 4.8790, 'magasin', 'intermarche', null],
    ['G20 · Maisons-Neuves', '25 rue Antonin Perrin, 69100 Villeurbanne', 45.7485, 4.8830, 'magasin', 'g20', null],
    ['Café des Charpennes', '12 place Charles Hernu, 69100 Villeurbanne', 45.7550, 4.8835, 'boutique', null, '10:00:00'],
    ['Carrefour City · Tonkin', '19 av. Salvador Allende, 69100 Villeurbanne', 45.7610, 4.8905, 'magasin', 'carrefour-city', null],
    ['Monoprix · Gratte-Ciel', '34 av. Henri Barbusse, 69100 Villeurbanne', 45.7650, 4.8995, 'magasin', 'monoprix', null],
    ['Boulangerie Flachet', '71 cours Émile Zola, 69100 Villeurbanne', 45.7635, 4.9090, 'boutique', null, null],
    ['Franprix · Cusset', '142 cours Émile Zola, 69100 Villeurbanne', 45.7560, 4.9155, 'magasin', 'franprix', null],
    ['Auchan · Bonnevay', '8 rue Léon Blum, 69100 Villeurbanne', 45.7485, 4.9110, 'magasin', 'auchan', '10:00:00'],
    ['Restaurant Le Passage', '19 av. Franklin Roosevelt, 69500 Bron', 45.7430, 4.8990, 'boutique', null, null],
    ['Carrefour City · Grange Blanche', '5 place d’Arsonval, 69008 Lyon', 45.7405, 4.8845, 'magasin', 'carrefour-city', null],
    // Tournée 5 (9 pts, boucle Sud-Ouest / Gerland-Confluence : indices 22..30)
    ['Intermarché · Moulin à Vent', '32 route de Vienne, 69008 Lyon', 45.7365, 4.8620, 'magasin', 'intermarche', null],
    ['Cantine États-Unis', '14 bd des États-Unis, 69008 Lyon', 45.7335, 4.8535, 'boutique', null, null],
    ['Franprix · Gerland', '40 av. Jean Jaurès, 69007 Lyon', 45.7305, 4.8445, 'magasin', 'franprix', null],
    ['G20 · Halle Tony Garnier', '17 av. Tony Garnier, 69007 Lyon', 45.7275, 4.8355, 'magasin', 'g20', '10:00:00'],
    ['Brasserie Confluence', '12 quai Rambaud, 69002 Lyon', 45.7295, 4.8280, 'boutique', null, null],
    ['Monoprix · Confluence', '112 cours Charlemagne, 69002 Lyon', 45.7335, 4.8255, 'magasin', 'monoprix', null],
    ['Auchan · Jean Macé Sud', '64 av. Berthelot, 69007 Lyon', 45.7365, 4.8325, 'magasin', 'auchan', null],
    ['Café Garibaldi', '88 rue Garibaldi, 69007 Lyon', 45.7380, 4.8430, 'boutique', null, null],
    ['Carrefour City · Jet d’Eau', '21 av. Berthelot, 69008 Lyon', 45.7385, 4.8565, 'magasin', 'carrefour-city', '10:00:00'],
    // Tournée 4 (8 pts, boucle Sud-Est / Mermoz-Parilly-Vénissieux : indices 31..38)
    ['Franprix · Bachut', '2 av. Berthelot, 69008 Lyon', 45.7370, 4.8780, 'magasin', 'franprix', null],
    ['Cantine Mermoz', '45 av. Jean Mermoz, 69008 Lyon', 45.7350, 4.8890, 'boutique', null, null],
    ['Auchan · Parilly', '12 bd Marcel Sembat, 69200 Vénissieux', 45.7310, 4.9010, 'magasin', 'auchan', null],
    ['Intermarché · Vénissieux Nord', '38 av. Jules Guesde, 69200 Vénissieux', 45.7240, 4.9080, 'magasin', 'intermarche', null],
    ['Boulangerie Vénissieux', '5 rue du Château, 69200 Vénissieux', 45.7175, 4.9010, 'boutique', null, '10:00:00'],
    ['G20 · Moulin Sud', '74 route de Vienne, 69200 Vénissieux', 45.7160, 4.8880, 'magasin', 'g20', null],
    ['Carrefour City · Saint-Fons', '19 av. Gabriel Péri, 69190 Saint-Fons', 45.7215, 4.8785, 'magasin', 'carrefour-city', null],
    ['Café des États', '91 bd des États-Unis, 69008 Lyon', 45.7295, 4.8730, 'boutique', null, null],
    // Tournée 3 (9 pts uniques indices 39..47 + 2 pts ouest de T1 pour atteindre 11 pts)
    ['Monoprix · Debourg', '28 av. Debourg, 69007 Lyon', 45.7415, 4.8520, 'magasin', 'monoprix', null],
    ['Café Perrache', '10 cours Charlemagne, 69002 Lyon', 45.7455, 4.8380, 'boutique', null, '10:00:00'],
    ['Franprix · Sainte-Blandine', '36 rue Smith, 69002 Lyon', 45.7510, 4.8220, 'magasin', 'franprix', null],
    ['Carrefour City · Vaise Sud', '18 rue Marietton, 69009 Lyon', 45.7660, 4.8180, 'magasin', 'carrefour-city', null],
    ['Boulangerie de Vaise', '44 Grande Rue de Vaise, 69009 Lyon', 45.7720, 4.8080, 'boutique', null, null],
    ['Intermarché · Gorge de Loup', '9 rue du Sergent Michel Berthet, 69009 Lyon', 45.7765, 4.8155, 'magasin', 'intermarche', null],
    ['G20 · Saint-Just', '16 rue de Trion, 69005 Lyon', 45.7740, 4.8285, 'magasin', 'g20', '10:00:00'],
    ['Cafétéria Fourvière', '4 montée de Fourvière, 69005 Lyon', 45.7640, 4.8310, 'boutique', null, null],
    ['Auchan · Saxe-Gambetta', '39 av. Jean Jaurès, 69007 Lyon', 45.7490, 4.8490, 'magasin', 'auchan', null],
];

$lieux = [];
$lieuxCoords = [];
foreach ($pointsDef as [$nom, $adresse, $lat, $lng, $type, $enseigne, $creneauFin]) {
    $id = $uuid();
    $pdo->prepare('INSERT INTO lieux (id,entreprise_id,nom,adresse,lat,lng,type,enseigne,creneau_fin,favori,cree_le,mis_a_jour_le) VALUES (?,?,?,?,?,?,?,?,?,0,?,?)')
        ->execute([$id, $E, mb_substr($nom, 0, 60), $adresse, $lat, $lng, $type, $enseigne, $creneauFin, $now, $now]);
    $lieux[] = $id;
    $lieuxCoords[$id] = [$lat, $lng];
}

// Tournées types 1 à 5 : 12, 10, 11, 8 et 9 points en boucle dans l'ordre de passage.
$boucles = [
    'Tournée 1' => range(0, 11),
    'Tournée 2' => range(12, 21),
    'Tournée 3' => [39, 40, 41, 4, 5, 42, 43, 44, 45, 46, 47],
    'Tournée 4' => range(31, 38),
    'Tournée 5' => range(22, 30),
];
$types = [];
foreach ($boucles as $nom => $indices) {
    $id = $uuid();
    $pdo->prepare('INSERT INTO tournees_types (id,entreprise_id,nom,cree_le,mis_a_jour_le) VALUES (?,?,?,?,?)')->execute([$id, $E, $nom, $now, $now]);
    foreach (array_values($indices) as $p => $idx) {
        $archive = ($nom === 'Tournée 1' && $p === 7) ? 1 : 0; // un point « pas cette semaine »
        $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id,lieu_id,position,archive) VALUES (?,?,?,?)')->execute([$id, $lieux[$idx], $p, $archive]);
    }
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
$segmentCourbe = static function (array $a, array $b): array {
    [$lat1, $lng1] = $a;
    [$lat2, $lng2] = $b;
    $dLat = $lat2 - $lat1;
    $dLng = $lng2 - $lng1;
    // Normale gauche dans (lng, lat) : courbe vers l'extérieur d'une boucle horaire, sans croisement.
    $pLng = -$dLat;
    $pLat = $dLng;

    return [
        [round($lng1, 5), round($lat1, 5)],
        [round($lng1 + $dLng * 0.34 + $pLng * 0.07, 5), round($lat1 + $dLat * 0.34 + $pLat * 0.07, 5)],
        [round($lng1 + $dLng * 0.67 + $pLng * 0.05, 5), round($lat1 + $dLat * 0.67 + $pLat * 0.05, 5)],
        [round($lng2, 5), round($lat2, 5)],
    ];
};

$tournee = static function (string $type, string $chauffeur, int $departIlYaMin, int $faits, int $echecs, int $retardMin, ?int $pauseDepuisMin, float $camionLat, float $camionLng) use ($pdo, $E, $uuid, $types, $lieuxCoords, $depotLat, $depotLng, $segmentCourbe, $now): void {
    $T = $uuid();
    $dateJour = date('Y-m-d');
    $depart = time() - $departIlYaMin * 60;
    $nb = ['Tournée 1' => 12, 'Tournée 2' => 10, 'Tournée 5' => 9][$type];
    $duree = $nb * 28 * 60;

    $affStmt = $pdo->prepare('SELECT id FROM affectations WHERE entreprise_id = ? AND date = ? AND tournee_type_id = ? AND chauffeur_id = ? LIMIT 1');
    $affStmt->execute([$E, $dateJour, $types[$type], $chauffeur]);
    $affectationId = $affStmt->fetchColumn() ?: null;
    if ($affectationId !== null) {
        $pdo->prepare('UPDATE affectations SET statut = ? WHERE id = ?')->execute(['en_cours', $affectationId]);
    }

    $pdo->prepare('INSERT INTO tournees (id,entreprise_id,chauffeur_id,affectation_id,tournee_type_id,tournee_type_nom,date,depart_prevu,depart_reel,retour_depot,duree_prevue_s,distance_prevue_m,fin_prevue,derniere_lat,derniere_lng,derniere_position_le,cree_le,mis_a_jour_le)
        VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?)')
        ->execute([$T, $E, $chauffeur, $affectationId, $types[$type], $type, $dateJour, date('H:i:00', $depart), date('Y-m-d H:i:s', $depart), $duree, $nb * 1900,
            date('Y-m-d H:i:s', $depart + $duree + $retardMin * 60), $camionLat, $camionLng, date('Y-m-d H:i:s', time() - 40), $now, $now]);
    $liens = $pdo->prepare('SELECT lieu_id FROM tournees_types_lieux WHERE tournee_type_id = ? ORDER BY position');
    $liens->execute([$types[$type]]);
    $arretsInseres = [];
    foreach ($liens->fetchAll(PDO::FETCH_COLUMN) as $p => $lieu) {
        $arretId = $uuid();
        $statut = $p < $faits ? 'fait' : ($p < $faits + $echecs ? 'echec' : 'prevu');
        $prevue = $depart + ($p + 1) * 28 * 60;
        $pdo->prepare('INSERT INTO arrets (id,entreprise_id,tournee_id,lieu_id,position,statut,arrivee_prevue,arrivee_reelle,fin_sur_place,motif_echec,cree_le) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$arretId, $E, $T, $lieu, $p, $statut, date('Y-m-d H:i:s', $prevue), $statut !== 'prevu' ? date('Y-m-d H:i:s', $prevue + $retardMin * 60) : null,
                $statut === 'fait' ? date('Y-m-d H:i:s', $prevue + $retardMin * 60 + 1200) : null, $statut === 'echec' ? 'Absent' : null, $now]);
        $arretsInseres[] = ['id' => $arretId, 'coords' => $lieuxCoords[$lieu]];
    }

    // Géométrie de plan simple par trajet (dépôt → arrêts → dépôt) enregistrée sur l'événement depart.
    $legs = [];
    if ($arretsInseres !== []) {
        $legs[] = [
            'from' => 'depot',
            'to' => $arretsInseres[0]['id'],
            'geometry' => $segmentCourbe([$depotLat, $depotLng], $arretsInseres[0]['coords']),
        ];
        for ($i = 0, $n = count($arretsInseres) - 1; $i < $n; $i++) {
            $legs[] = [
                'from' => $arretsInseres[$i]['id'],
                'to' => $arretsInseres[$i + 1]['id'],
                'geometry' => $segmentCourbe($arretsInseres[$i]['coords'], $arretsInseres[$i + 1]['coords']),
            ];
        }
        $dernier = $arretsInseres[count($arretsInseres) - 1];
        $legs[] = [
            'from' => $dernier['id'],
            'to' => 'depot',
            'geometry' => $segmentCourbe($dernier['coords'], [$depotLat, $depotLng]),
        ];
    }
    $pdo->prepare('INSERT INTO evenements (id,entreprise_id,utilisateur_id,tournee_id,type,contenu,heure_telephone) VALUES (?,?,?,?,?,?,?)')
        ->execute([$uuid(), $E, $chauffeur, $T, 'depart', json_encode(['type' => 'depart', 'tourId' => $T, 'data' => ['plan' => ['legs' => $legs]]], JSON_UNESCAPED_UNICODE), date('Y-m-d H:i:s', $depart)]);

    if ($pauseDepuisMin !== null) {
        $pdo->prepare('INSERT INTO pauses (id,entreprise_id,tournee_id,debut,motif,cree_le) VALUES (?,?,?,?,?,?)')
            ->execute([$uuid(), $E, $T, date('Y-m-d H:i:s', time() - $pauseDepuisMin * 60), 'Déjeuner', $now]);
    }
};
$tournee('Tournée 1', $karim, 200, 8, 0, 12, null, 45.7582, 4.8500);
$tournee('Tournée 2', $sofiane, 180, 5, 1, 0, null, 45.7595, 4.9135);
$tournee('Tournée 5', $mehdi, 150, 4, 0, -6, 14, 45.7285, 4.8315);

echo "Base {$base} remplie : 7 comptes (mot de passe Demo2026!), 48 points, 5 tournées types, planning de la semaine, 3 tournées en cours.\n";
