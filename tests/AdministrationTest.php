<?php
declare(strict_types=1);

/**
 * V1.7 — Administration Prime Logistics : droit « propriétaire », compte propriétaire protégé (B2),
 * dernier administrateur, changement d'entreprise, création d'entreprise, aucune donnée métier.
 *
 * Base `prime_logistics_test`, serveur HTTP de test sur le port 8062.
 * Exécution : php tests/AdministrationTest.php
 */
require __DIR__ . '/support/forfaits-env.php';

$banc = new Banc('administration-v17', 8062);
$prime = $banc->entreprise('Prime Vision', 'interne', [], ['patron' => 'admin', 'second' => 'admin']);
$banc->sql('UPDATE utilisateurs SET proprietaire = 1 WHERE id = ?', [$prime['comptes']['patron']['id']]);
$fin = date('Y-m-d H:i:s', time() + 86400 * 10);
$client = $banc->entreprise('Client Alpha', 'essai', ['fin_le' => $fin], ['chef' => 'admin', 'bureau' => 'dispatcher', 'route' => 'chauffeur', 'route2' => 'chauffeur']);
$autre = $banc->entreprise('Client Beta', 'essentiel', ['mode' => 'manuel', 'chauffeurs_max' => 3], ['boss' => 'admin']);
$banc->sql('INSERT INTO lieux (id, entreprise_id, nom, numero, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [uuid(), $client['id'], 'SECRET-LIEU', 'S-1', 'SECRET-RUE', 45.7, 4.8, 'magasin']);
$banc->demarrer();

$patron = $banc->connexion($prime['comptes']['patron']['email']);
$second = $banc->connexion($prime['comptes']['second']['email']);
$chef = $banc->connexion($client['comptes']['chef']['email']);
$bureau = $banc->connexion($client['comptes']['bureau']['email']);
$route = $banc->connexion($client['comptes']['route']['email']);
$proprietaire = $banc->sql('SELECT * FROM utilisateurs WHERE id = ?', [$prime['comptes']['patron']['id']])[0];

$actions = ['entreprises', 'entreprise', 'entreprise.modifier', 'entreprise.creer', 'entreprise.desactiver', 'entreprise.reactiver', 'stripe.arreter', 'siren',
    'essai.prolonger', 'forfait.offrir', 'utilisateurs', 'compte.ajouter', 'compte.lien', 'compte.desactiver', 'compte.reactiver', 'compte.deplacer', 'email.renvoyer'];
$lectures = ['entreprises', 'entreprise', 'utilisateurs', 'siren'];

section('Routes proprio.* fermées', static function () use ($banc, $actions, $lectures, $client, $patron, $second, $chef, $bureau, $route): void {
    foreach (['administrateur ordinaire' => $chef, 'administrateur de Prime sans le droit' => $second, 'dispatcher' => $bureau, 'chauffeur' => $route] as $qui => $session) {
        $ouvertes = [];
        foreach ($actions as $a) {
            $r = $banc->api('proprio.' . $a, ['id' => $client['id']], $session);
            if ($r['status'] !== 403) {
                $ouvertes[] = "$a:{$r['status']}";
            }
        }
        verifier("$qui : toutes refusées", $ouvertes === [], implode(' ', $ouvertes));
    }
    $ouvertes = [];
    foreach (array_diff($actions, $lectures) as $a) {
        $r = $banc->api('proprio.' . $a, ['id' => $client['id']], $patron, false);
        if ($r['status'] !== 403) {
            $ouvertes[] = "$a:{$r['status']}";
        }
    }
    verifier('propriétaire sans CSRF : écritures refusées', $ouvertes === [], implode(' ', $ouvertes));
    verifier('propriétaire : liste ouverte', $banc->api('proprio.entreprises', [], $patron)['status'] === 200);
});

section('« Voir en tant que » : aucune action propriétaire', static function () use ($banc, $actions, $patron, $prime): void {
    $vue = $banc->api('auth.apercu.start', ['utilisateur_id' => $prime['comptes']['second']['id']], $patron);
    $session = $vue['cookie'] !== null ? ['cookie' => $vue['cookie'], 'csrf' => (string) ($vue['data']['csrf'] ?? $patron['csrf'])] : $patron;
    verifier('aperçu démarré', $vue['status'] === 200, $vue['raw']);
    $ouvertes = [];
    foreach ($actions as $a) {
        $r = $banc->api('proprio.' . $a, ['id' => $prime['id']], $session);
        if ($r['status'] !== 403) {
            $ouvertes[] = "$a:{$r['status']}";
        }
    }
    verifier('en aperçu : toutes refusées', $ouvertes === [], implode(' ', $ouvertes));
    $banc->api('auth.apercu.stop', [], $session);
});

section('B2 · compte propriétaire protégé', static function () use ($banc, $second, $prime, $proprietaire): void {
    $id = $proprietaire['id'];
    foreach (['users.reset_password' => ['id' => $id], 'users.deactivate' => ['id' => $id],
        'users.update' => ['id' => $id, 'email' => 'pirate@example.test'], 'users.update ' => ['id' => $id, 'role' => 'chauffeur'],
        'users.update  ' => ['id' => $id, 'nom' => 'Renommé par un autre']] as $action => $corps) {
        $r = $banc->api(trim($action), $corps, $second);
        verifier('B2 ' . trim($action) . ' (' . implode(',', array_keys($corps)) . ') par un autre administrateur : refusé', $r['status'] === 403, $r['status'] . ' ' . $r['raw']);
    }
    $apres = $banc->sql('SELECT * FROM utilisateurs WHERE id = ?', [$id])[0];
    verifier('B2 : compte inchangé', $apres['password_hash'] === $proprietaire['password_hash'] && $apres['email'] === $proprietaire['email']
        && $apres['role'] === 'admin' && (int) $apres['actif'] === 1 && $apres['nom'] === $proprietaire['nom']);
    $moi = $banc->connexion($proprietaire['email']);
    $r = $banc->api('users.update', ['id' => $id, 'nom' => 'Hamdi', 'telephone' => '0600000000', 'email' => $proprietaire['email'], 'role' => 'admin'], $moi);
    verifier('B2 : le propriétaire change son nom et son téléphone', $r['status'] === 200, $r['raw']);
    verifier('B2 : le propriétaire ne change pas son e-mail ici', $banc->api('users.update', ['id' => $id, 'email' => 'autre@example.test'], $moi)['status'] === 403);
    verifier('B2 : ni son mot de passe temporaire', $banc->api('users.reset_password', ['id' => $id], $moi)['status'] === 403);
});

section('Dernier administrateur et compte propriétaire', static function () use ($banc, $patron, $client, $prime): void {
    $r = $banc->api('proprio.compte.desactiver', ['id' => $client['comptes']['chef']['id']], $patron);
    verifier('dernier administrateur : non désactivable', $r['status'] === 409, $r['raw']);
    $r = $banc->api('proprio.compte.deplacer', ['id' => $client['comptes']['chef']['id'], 'entrepriseId' => $prime['id'], 'role' => 'admin'], $patron);
    verifier('dernier administrateur : non déplaçable', $r['status'] === 409, $r['raw']);
    verifier('propriétaire non désactivable', $banc->api('proprio.compte.desactiver', ['id' => $prime['comptes']['patron']['id']], $patron)['status'] === 409);
    verifier('entreprise du propriétaire non désactivable', $banc->api('proprio.entreprise.desactiver', ['id' => $prime['id'], 'motif' => 'usage'], $patron)['status'] === 409);
});

section('Changement d’entreprise', static function () use ($banc, $patron, $client, $autre): void {
    $chauffeur = $client['comptes']['route']['id'];
    $type = uuid();
    $banc->sql('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)', [$type, $client['id'], 'Tournée']);
    $tournee = static function (string $statut, string $date) use ($banc, $client, $chauffeur, $type): string {
        $id = uuid();
        $banc->sql('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date, statut) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$id, $client['id'], $chauffeur, $type, 'Tournée', $date, $statut]);

        return $id;
    };
    $ancienne = $tournee('terminee', date('Y-m-d', time() - 86400 * 3));
    $encours = $tournee('en_cours', date('Y-m-d'));
    $demande = ['id' => $chauffeur, 'entrepriseId' => $autre['id'], 'role' => 'chauffeur'];
    $r = $banc->api('proprio.compte.deplacer', $demande, $patron);
    verifier('tournée en cours : refusé', $r['status'] === 409, $r['raw']);
    $banc->sql("UPDATE tournees SET statut = 'terminee' WHERE id = ?", [$encours]);
    $r = $banc->api('proprio.compte.deplacer', $demande, $patron);
    verifier('déplacement accepté', $r['status'] === 200, $r['raw']);
    verifier('historique intact dans l’ancienne entreprise', $banc->un('SELECT chauffeur_id FROM tournees WHERE id = ?', [$ancienne]) === $chauffeur
        && $banc->un('SELECT entreprise_id FROM utilisateurs WHERE id = ?', [$chauffeur]) === $client['id']);
    $email = $client['comptes']['route']['email'];
    verifier('un seul compte actif pour l’e-mail', (int) $banc->un('SELECT COUNT(*) FROM utilisateurs WHERE email = ? AND actif = 1', [$email]) === 1);
    verifier('ancien compte non réactivable', $banc->api('proprio.compte.reactiver', ['id' => $chauffeur], $patron)['status'] === 409);
    $nouveau = (string) $banc->un('SELECT id FROM utilisateurs WHERE email = ? AND actif = 1', [$email]);
    $r = $banc->api('proprio.compte.deplacer', ['id' => $nouveau, 'entrepriseId' => $client['id'], 'role' => 'chauffeur'], $patron);
    verifier('retour possible, sur l’ancien compte', $r['status'] === 200 && (string) $banc->un('SELECT id FROM utilisateurs WHERE email = ? AND actif = 1', [$email]) === $chauffeur, $r['raw']);
});

section('Création d’entreprise : tout ou rien', static function () use ($banc, $patron, $client): void {
    $avant = [(int) $banc->un('SELECT COUNT(*) FROM entreprises'), (int) $banc->un('SELECT COUNT(*) FROM utilisateurs'), (int) $banc->un('SELECT COUNT(*) FROM essais_siren')];
    $demande = ['siren' => '732829320', 'nom' => 'Nouvelle', 'adresse' => '1 rue A, 75001 Paris', 'forfait' => 'pro', 'chauffeurs' => 2, 'duree' => '3',
        'comptes' => [['nom' => 'A', 'email' => 'nouvel.admin@example.test', 'role' => 'admin'], ['nom' => 'B', 'email' => $client['comptes']['chef']['email'], 'role' => 'chauffeur']]];
    $r = $banc->api('proprio.entreprise.creer', $demande, $patron);
    verifier('un compte refusé : création refusée', $r['status'] === 409, $r['raw']);
    $apres = [(int) $banc->un('SELECT COUNT(*) FROM entreprises'), (int) $banc->un('SELECT COUNT(*) FROM utilisateurs'), (int) $banc->un('SELECT COUNT(*) FROM essais_siren')];
    verifier('rien n’est écrit', $avant === $apres, implode(',', $avant) . ' / ' . implode(',', $apres));
    $demande['comptes'][1]['email'] = 'nouveau.chauffeur@example.test';
    $r = $banc->api('proprio.entreprise.creer', $demande, $patron);
    verifier('création acceptée', $r['status'] === 200, $r['raw']);
    verifier('SIREN noté : pas d’essai gratuit ensuite', (int) $banc->un("SELECT COUNT(*) FROM essais_siren WHERE siren = '732829320'") === 1);
});

section('Aucune donnée métier dans les réponses', static function () use ($banc, $patron, $client): void {
    $brut = $banc->api('proprio.entreprises', [], $patron)['raw'] . $banc->api('proprio.entreprise', ['id' => $client['id']], $patron)['raw']
        . $banc->api('proprio.utilisateurs', [], $patron)['raw'];
    verifier('ni points, ni adresses de livraison', !str_contains($brut, 'SECRET-LIEU') && !str_contains($brut, 'SECRET-RUE'));
    verifier('ni mot de passe haché', !str_contains($brut, '$2y$'));
});

section('Objet de l’e-mail de désactivation : élision', function () use ($banc, $prime): void {
    $admin = new \PrimeLogistics\Services\Administration\Administration($banc->pdo, ['id' => $prime['comptes']['patron']['id'], 'nom' => 'Hamdi']);
    foreach (['Transports Lys' => 'L’accès de Transports Lys est désactivé', 'Épicerie Lys' => 'L’accès d’Épicerie Lys est désactivé'] as $nom => $attendu) {
        $e = $banc->entreprise($nom, 'essai', [], ['chef' => 'admin']);
        $marque = $banc->marque();
        $admin->desactiver($e['id'], ['motif' => 'usage']);
        $sujets = array_column($banc->mails($marque), 'sujet');
        verifier($attendu, $sujets === [$attendu], implode(' | ', $sujets));
    }
});

section('Accords : fiche d’entreprise et offre refusée', static function () use ($banc, $patron): void {
    foreach ([0 => '0 chauffeur sur 3', 1 => '1 chauffeur sur 3', 2 => '2 chauffeurs sur 3'] as $n => $attendu) {
        $roles = ['chef' => 'admin'];
        for ($i = 1; $i <= $n; $i++) {
            $roles["route$i"] = 'chauffeur';
        }
        $e = $banc->entreprise('Accord ' . $n, 'pro', ['chauffeurs_max' => 3, 'mode' => 'offert'], $roles);
        $r = $banc->api('proprio.entreprise', ['id' => $e['id']], $patron);
        verifier("fiche : « $attendu »", str_contains($r['raw'], $attendu . ','), $r['raw']);
        if ($n === 1) {
            $r = $banc->api('proprio.forfait.offrir', ['id' => $e['id'], 'forfait' => 'pro', 'chauffeurs' => 0], $patron);
            verifier('offre refusée : « au moins 1 chauffeur, »', str_contains($r['message'], 'au moins 1 chauffeur,'), $r['raw']);
        }
    }
});

bilan();
