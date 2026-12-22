<?php
declare(strict_types=1);

/**
 * Donne le droit d'administration Prime Logistics à un compte. Seul moyen de le donner.
 * Usage : php scripts/definir-proprietaire.php --email=adresse@exemple.fr
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Support\Database;

$email = trim((string) (getopt('', ['email:'])['email'] ?? ''));
if ($email === '') {
    fwrite(STDERR, "Usage : --email=adresse@exemple.fr\n");
    exit(1);
}
$pdo = Database::get(Config::all());
$requete = $pdo->prepare('SELECT u.id, u.nom, e.nom AS entreprise FROM utilisateurs u JOIN entreprises e ON e.id = u.entreprise_id WHERE u.email = ? AND u.actif = 1');
$requete->execute([$email]);
$comptes = $requete->fetchAll(\PDO::FETCH_ASSOC);
if (count($comptes) !== 1) {
    fwrite(STDERR, $comptes === [] ? "Aucun compte actif avec cette adresse.\n" : "Cette adresse existe dans plusieurs entreprises : rien n'est modifié.\n");
    exit(1);
}
$pdo->prepare('UPDATE utilisateurs SET proprietaire = 1 WHERE id = ?')->execute([$comptes[0]['id']]);
echo $comptes[0]['nom'] . ' (' . $comptes[0]['entreprise'] . ") administre maintenant Prime Logistics.\n";
