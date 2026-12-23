<?php
declare(strict_types=1);

/**
 * V1.7 — Inscription et mot de passe : fermée, parcours complet, codes, adresse connue, SIREN,
 * liens à usage unique, temps de réponse (M3), journaux sans code ni jeton.
 *
 * Base `prime_logistics_test`, serveur sur le port 8065, faux serveur SMTP sur le port 8098.
 * Exécution : php tests/InscriptionTest.php          (--smtp : interne, serveur SMTP lent)
 */
if (($argv[1] ?? '') === '--smtp') {
    $ecoute = stream_socket_server('tcp://127.0.0.1:8098') ?: exit(1);
    while (true) {
        $c = @stream_socket_accept($ecoute, 3600);
        if ($c === false) {
            continue;
        }
        sleep(2); // Un vrai serveur d'envoi met du temps à répondre.
        fwrite($c, "220 faux\r\n");
        $donnees = false;
        while (($ligne = fgets($c)) !== false) {
            if ($donnees) {
                if ($ligne === ".\r\n") {
                    $donnees = false;
                    fwrite($c, "250 OK\r\n");
                }
                continue;
            }
            $mot = strtoupper(substr($ligne, 0, 4));
            if ($mot === 'DATA') {
                $donnees = true;
                fwrite($c, "354 ok\r\n");
            } elseif ($mot === 'QUIT') {
                break;
            } else {
                fwrite($c, "250 OK\r\n");
            }
        }
        fclose($c);
    }
}
require __DIR__ . '/support/forfaits-env.php';

use PrimeLogistics\Support\FileCache;

$ouvert = [
    'inscription' => ['ouverte' => true],
    'rate_limit' => ['inscription' => ['siren' => 500, 'envoyer' => 500, 'renvoyer' => 500, 'valider' => 500],
        'auth' => ['mdp' => ['demander' => 500, 'lien' => 500, 'changer' => 500]]],
];
$banc = new Banc('inscription-v17', 8065, $ouvert);
$banc->demarrer();

$dossierLogs = RACINE . '/storage/logs';
$tailles = [];
foreach (glob($dossierLogs . '/*.log') ?: [] as $f) {
    $tailles[$f] = filesize($f);
}
$secrets = [];

/** SIREN valide (clé de Luhn) à partir de 8 chiffres. */
$siren = static function (): string {
    $base = (string) random_int(10000000, 99999999);
    for ($c = 0; $c <= 9; $c++) {
        if (PrimeLogistics\Services\Comptes\Siren::valide($base . $c)) {
            return $base . $c;
        }
    }

    return '732829320';
};
$heures = new FileCache(RACINE . '/storage/cache/rate-limit-heure');
$liberer = static function () use ($heures, $banc): void {
    foreach (['mdp-demander', 'mdp-lien', 'mdp-changer'] as $cle) {
        $heures->set($cle . ':127.0.0.1', [], 1);
    }
    $banc->sql('UPDATE inscriptions SET cree_le = cree_le - INTERVAL 2 HOUR, envois_depuis = envois_depuis - INTERVAL 2 HOUR, dernier_envoi = dernier_envoi - INTERVAL 2 HOUR');
};
$saisie = static fn (string $email, string $numero): array => [
    'siren' => $numero, 'nom' => 'Transports Évêché', 'adresse_siege' => '12 rue de l’Église, 69001 Lyon',
    'contact_nom' => 'Camille Test', 'telephone' => '0601020304', 'email' => $email, 'password' => 'MotDePasse-Essai-1', 'cgv' => true,
    'chauffeurs' => 3, 'type_livraison' => 'magasins', 'depot' => ['label' => 'Dépôt', 'lat' => 45.76, 'lng' => 4.83],
];
$demander = static function (string $email, string $numero) use ($banc, $saisie, &$secrets): array {
    $marque = $banc->marque();
    $r = $banc->api('inscription.envoyer', $saisie($email, $numero));
    $mail = $banc->mails($marque)[0] ?? ['sujet' => '', 'texte' => '', 'a' => ''];
    preg_match('/Code : (\d{6})/', $mail['texte'], $m);
    if (isset($m[1])) {
        $secrets[] = $m[1];
    }

    return ['r' => $r, 'id' => (string) ($r['data']['id'] ?? ''), 'code' => $m[1] ?? '', 'mail' => $mail];
};
$faux = static fn (string $code): string => $code === '000000' ? '111111' : '000000';

section('Inscription fermée', static function () use ($banc, $ouvert, $saisie, $siren): void {
    $banc->configurer(array_replace_recursive($ouvert, ['inscription' => ['ouverte' => false]]));
    verifier('état : fermée', ($banc->api('inscription.etat')['data']['ouverte'] ?? null) === false);
    foreach (['inscription.siren', 'inscription.adresse', 'inscription.envoyer', 'inscription.renvoyer', 'inscription.valider'] as $action) {
        $r = $banc->api($action, $saisie('x@example.test', $siren()));
        verifier("$action refusée", $r['status'] === 403 && $r['code'] === 'INSCRIPTION_FERMEE', $r['status'] . ' ' . $r['code']);
    }
    verifier('rien en base', (int) $banc->un('SELECT COUNT(*) FROM inscriptions') === 0);
    $banc->configurer($ouvert);
});

$numero = $siren();
section('Parcours complet', static function () use ($banc, $demander, $numero, $faux): void {
    $d = $demander('camille@example.test', $numero);
    verifier('demande acceptée et code envoyé', $d['r']['status'] === 200 && $d['code'] !== '' && $d['mail']['a'] === 'camille@example.test', $d['r']['raw']);
    verifier('aucune entreprise avant le code', (int) $banc->un('SELECT COUNT(*) FROM entreprises') === 0);
    $r = $banc->api('inscription.valider', ['id' => $d['id'], 'code' => $faux($d['code'])]);
    verifier('code faux refusé', $r['status'] === 400 && $r['code'] === 'CODE_REFUSE', $r['raw']);
    $r = $banc->api('inscription.valider', ['id' => $d['id'], 'code' => $d['code']]);
    verifier('code juste : connecté', $r['status'] === 200 && $r['cookie'] !== null, $r['raw']);
    $e = $banc->sql('SELECT * FROM entreprises')[0] ?? [];
    $a = $banc->abonnement((string) ($e['id'] ?? ''));
    verifier('entreprise, dépôt et SIREN', ($e['siren'] ?? '') === $numero && ($e['depot_lat'] ?? null) !== null);
    $jours = (strtotime((string) ($a['fin_le'] ?? 'now')) - time()) / 86400;
    verifier('essai de 14 jours', ($a['forfait'] ?? '') === 'essai' && $jours > 13.9 && $jours <= 14, (string) $jours);
    verifier('SIREN marqué', (int) $banc->un('SELECT COUNT(*) FROM essais_siren WHERE siren = ?', [$numero]) === 1);
    $moi = $banc->api('auth.me', [], ['cookie' => $r['cookie'], 'csrf' => '']);
    verifier('session administrateur en essai', ($moi['data']['utilisateur']['role'] ?? '') === 'admin' && ($moi['data']['entreprise']['forfait']['code'] ?? '') === 'essai', $moi['raw']);
    verifier('code à usage unique', $banc->api('inscription.valider', ['id' => $d['id'], 'code' => $d['code']])['status'] === 400);
});

section('Code expiré, cinq essais, trois envois', static function () use ($banc, $demander, $siren, $faux, $liberer): void {
    $liberer();
    $d = $demander('expire@example.test', $siren());
    $banc->sql('UPDATE inscriptions SET expire_le = ? WHERE id = ?', [date('Y-m-d H:i:s', time() - 1), $d['id']]);
    $r = $banc->api('inscription.valider', ['id' => $d['id'], 'code' => $d['code']]);
    verifier('code expiré refusé', $r['status'] === 400 && str_contains($r['message'], 'expiré'), $r['raw']);
    $liberer();
    $d = $demander('essais@example.test', $siren());
    for ($i = 0; $i < 5; $i++) {
        $banc->api('inscription.valider', ['id' => $d['id'], 'code' => $faux($d['code'])]);
    }
    $r = $banc->api('inscription.valider', ['id' => $d['id'], 'code' => $d['code']]);
    verifier('après 5 essais, même le bon code est refusé', $r['status'] === 400 && str_contains($r['message'], 'Trop d’essais'), $r['raw']);
    $liberer();
    $d = $demander('envois@example.test', $siren());
    $r = $banc->api('inscription.renvoyer', ['id' => $d['id']]);
    verifier('renvoi immédiat refusé', $r['status'] === 400 && str_contains($r['message'], 'minute'), $r['raw']);
    foreach ([2, 3] as $envoi) {
        $banc->sql('UPDATE inscriptions SET dernier_envoi = dernier_envoi - INTERVAL 2 MINUTE WHERE id = ?', [$d['id']]);
        verifier("envoi n°$envoi", $banc->api('inscription.renvoyer', ['id' => $d['id']])['status'] === 200);
    }
    $banc->sql('UPDATE inscriptions SET dernier_envoi = dernier_envoi - INTERVAL 2 MINUTE WHERE id = ?', [$d['id']]);
    $r = $banc->api('inscription.renvoyer', ['id' => $d['id']]);
    verifier('4e envoi dans l’heure refusé', $r['status'] === 400 && str_contains($r['message'], 'Trois codes'), $r['raw']);
});

section('Adresse déjà connue : réponse identique', static function () use ($banc, $demander, $siren, $liberer): void {
    $liberer();
    $neuve = $demander('neuve@example.test', $siren());
    $connue = $demander('camille@example.test', $siren());
    verifier('même statut et même forme', $neuve['r']['status'] === $connue['r']['status'] && array_keys($neuve['r']['data']) === array_keys($connue['r']['data']));
    verifier('e-mail « vous avez déjà un compte », sans code', $connue['mail']['sujet'] === 'Vous avez déjà un compte' && $connue['code'] === '');
    $r1 = $banc->api('inscription.valider', ['id' => $neuve['id'], 'code' => $neuve['code'] === '123456' ? '654321' : '123456']);
    $r2 = $banc->api('inscription.valider', ['id' => $connue['id'], 'code' => '123456']);
    verifier('même refus au code', $r1['raw'] === $r2['raw'], $r1['raw'] . ' / ' . $r2['raw']);
});

section('SIREN : invalide, déjà actif, essai déjà utilisé, annuaire en panne', static function () use ($banc, $demander, $siren, $numero, $liberer): void {
    $liberer();
    $r = $banc->api('inscription.siren', ['siren' => '123456789']);
    verifier('clé fausse refusée', $r['status'] === 400 && $r['code'] === 'SIREN_INVALIDE', $r['raw']);
    $r = $demander('doublon@example.test', $numero)['r'];
    verifier('entreprise active refusée', $r['status'] === 400 && str_contains($r['message'], 'déjà un compte'), $r['raw']);
    // Aucun accès à l'extérieur (proxy mort) : la saisie reste possible à la main.
    $r = $banc->api('inscription.siren', ['siren' => $siren()]);
    verifier('annuaire injoignable : réponse non bloquante', $r['status'] === 200 && ($r['data']['trouve'] ?? null) === false, $r['raw']);
    $banc->sql('UPDATE utilisateurs u JOIN entreprises e ON e.id = u.entreprise_id SET u.actif = 0 WHERE e.siren = ?', [$numero]);
    $liberer();
    $d = $demander('retour@example.test', $numero);
    $r = $banc->api('inscription.valider', ['id' => $d['id'], 'code' => $d['code']]);
    verifier('essai déjà utilisé : compte créé sans essai', $r['status'] === 200 && ($r['data']['essai_refuse'] ?? null) === true, $r['raw']);
    $moi = $banc->api('auth.me', [], ['cookie' => (string) $r['cookie'], 'csrf' => '']);
    verifier('lecture seule', ($moi['data']['entreprise']['forfait']['statut'] ?? '') === 'lecture_seule', $moi['raw']);
});

$societe = $banc->entreprise('Mots de passe', 'interne', [], ['chef' => 'admin']);
$compte = $societe['comptes']['chef'];
$lien = static function () use ($banc, $compte, $liberer, &$secrets): string {
    $liberer();
    $marque = $banc->marque();
    $banc->api('auth.mdp.demander', ['email' => $compte['email']]);
    preg_match('/jeton=([a-f0-9]{64})/', $banc->mails($marque)[0]['texte'] ?? '', $m);
    if (isset($m[1])) {
        $secrets[] = $m[1];
    }

    return $m[1] ?? '';
};
$changer = static function (string $jeton, string $mdp) use ($banc, $liberer): array {
    $liberer();

    return $banc->api('auth.mdp.changer', ['jeton' => $jeton, 'password' => $mdp]);
};

section('Lien de mot de passe : remplacé, expiré, usage unique, sessions fermées', static function () use ($banc, $compte, $lien, $changer): void {
    $session = $banc->connexion($compte['email']);
    $premier = $lien();
    $second = $lien();
    verifier('deux liens reçus', $premier !== '' && $second !== '' && $premier !== $second);
    verifier('lien remplacé refusé', $changer($premier, 'Nouveau-Secret-22')['status'] === 410);
    $banc->sql('UPDATE liens_mdp SET expire_le = ? WHERE utilisateur_id = ?', [date('Y-m-d H:i:s', time() - 1), $compte['id']]);
    verifier('lien expiré refusé', $changer($second, 'Nouveau-Secret-22')['status'] === 410);
    $jeton = $lien();
    verifier('mot de passe trop court refusé', $changer($jeton, 'court')['status'] === 400);
    verifier('lien valable accepté', $changer($jeton, 'Nouveau-Secret-22')['status'] === 200);
    verifier('lien déjà utilisé refusé', $changer($jeton, 'Autre-Secret-333')['status'] === 410);
    verifier('session ouverte avant le changement : fermée', $banc->api('auth.me', [], $session)['status'] === 401);
    verifier('nouveau mot de passe', $banc->connexion($compte['email'], 'Nouveau-Secret-22')['cookie'] !== '');
});

section('M3 · le temps de réponse ne dit pas si l’adresse existe', static function () use ($banc, $compte, $ouvert, $liberer): void {
    $smtp = proc_open([PHP_BINARY, __FILE__, '--smtp'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $tuyaux);
    usleep(600000);
    $banc->configurer(array_replace_recursive($ouvert, ['mail' => ['hote' => '127.0.0.1', 'port' => 8098, 'securite' => 'aucune']]));
    $mesurer = static function (string $email) use ($banc, $liberer): array {
        $liberer();
        $debut = microtime(true);
        $r = $banc->api('auth.mdp.demander', ['email' => $email]);

        return [microtime(true) - $debut, $r];
    };
    [$connu, $r1] = $mesurer($compte['email']);
    [$inconnu, $r2] = $mesurer('personne@example.test');
    verifier('réponses identiques', $r1['raw'] === $r2['raw'] && $r1['status'] === 200);
    verifier('durées égales', abs($connu - $inconnu) < 0.5, sprintf('connue %.2f s, inconnue %.2f s', $connu, $inconnu));
    proc_terminate($smtp);
    $banc->configurer($ouvert);
});

section('Journaux sans code ni jeton', static function () use ($dossierLogs, $tailles, &$secrets): void {
    $ajout = '';
    foreach (glob($dossierLogs . '/*.log') ?: [] as $f) {
        $ajout .= (string) file_get_contents($f, false, null, (int) ($tailles[$f] ?? 0));
    }
    $trouves = array_filter($secrets, static fn (string $s): bool => preg_match('/(?<![0-9a-f])' . $s . '(?![0-9a-f])/', $ajout) === 1);
    verifier('aucun code ni jeton (' . count($secrets) . ' contrôlés)', count($secrets) >= 6 && $trouves === []);
});

$liberer();
bilan();
