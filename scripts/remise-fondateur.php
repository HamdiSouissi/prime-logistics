<?php
declare(strict_types=1);

/**
 * Remise fondateur (-20 % pendant 12 mois) : au plus 10 entreprises.
 * Usage : php scripts/remise-fondateur.php --siren=123456782
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Support\Database;

$siren = preg_replace('/\s+/', '', (string) (getopt('', ['siren:'])['siren'] ?? ''));
if (!preg_match('/^\d{9}$/', (string) $siren)) {
    fwrite(STDERR, "Usage : --siren=123456782\n");
    exit(1);
}
$pdo = Database::get(Config::all());
// Verrou nommé : deux exécutions ne dépassent jamais dix.
if ((int) $pdo->query("SELECT GET_LOCK('pl_fondateur', 10)")->fetchColumn() !== 1) {
    fwrite(STDERR, "Une autre exécution est en cours.\n");
    exit(1);
}
try {
    $requete = $pdo->prepare('SELECT e.id, e.nom, a.fondateur FROM entreprises e JOIN abonnements a ON a.entreprise_id = e.id WHERE e.siren = ?');
    $requete->execute([$siren]);
    $entreprises = $requete->fetchAll(\PDO::FETCH_ASSOC);
    if (count($entreprises) !== 1) {
        fwrite(STDERR, count($entreprises) . " entreprise(s) pour ce SIREN : rien n'est modifié.\n");
        exit(1);
    }
    $deja = (int) $pdo->query('SELECT COUNT(*) FROM abonnements WHERE fondateur = 1')->fetchColumn();
    if (!empty($entreprises[0]['fondateur'])) {
        echo $entreprises[0]['nom'] . " a déjà la remise ($deja sur 10).\n";
    } elseif ($deja >= 10) {
        fwrite(STDERR, "Les dix remises fondateur sont déjà données.\n");
        exit(1);
    } else {
        $pdo->prepare('UPDATE abonnements SET fondateur = 1 WHERE entreprise_id = ?')->execute([$entreprises[0]['id']]);
        echo $entreprises[0]['nom'] . ' : remise fondateur donnée (' . ($deja + 1) . " sur 10). Elle s'applique au prochain paiement Stripe.\n";
    }
} finally {
    $pdo->query("SELECT RELEASE_LOCK('pl_fondateur')");
}
