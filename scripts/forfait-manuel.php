<?php
declare(strict_types=1);

/**
 * Forfait réglé hors Stripe (virement, chèque). Simulation sans --appliquer.
 * Usage : php scripts/forfait-manuel.php --siren=123456782 --forfait=pro --chauffeurs=5 --jusqu-au=2027-12-31 [--appliquer]
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Support\Database;

$options = getopt('', ['siren:', 'forfait:', 'chauffeurs:', 'jusqu-au:', 'appliquer']);
$siren = (string) ($options['siren'] ?? '');
$forfait = (string) ($options['forfait'] ?? '');
$chauffeurs = (int) ($options['chauffeurs'] ?? 0);
$fin = \DateTimeImmutable::createFromFormat('!Y-m-d', (string) ($options['jusqu-au'] ?? ''));
if (!preg_match('/^\d{9}$/', $siren) || !in_array($forfait, CatalogueForfaits::PAYANTS, true)
    || $chauffeurs < 1 || $fin === false || $fin < new \DateTimeImmutable()) {
    fwrite(STDERR, "Usage : --siren=… --forfait=essentiel|pro|frais --chauffeurs=N --jusqu-au=AAAA-MM-JJ [--appliquer]\n");
    exit(1);
}
$pdo = Database::get(Config::all());
$requete = $pdo->prepare(
    'SELECT e.id, e.nom, a.forfait, a.mode, a.stripe_statut, a.stripe_abonnement
     FROM entreprises e JOIN abonnements a ON a.entreprise_id = e.id WHERE e.siren = ?'
);
$requete->execute([$siren]);
$trouvees = $requete->fetchAll(\PDO::FETCH_ASSOC);
if (count($trouvees) !== 1) {
    fwrite(STDERR, count($trouvees) . " entreprise(s) pour ce SIREN : rien n'est modifié.\n");
    exit(1);
}
$e = $trouvees[0];
if (!empty($e['stripe_abonnement']) && !in_array($e['stripe_statut'], ['canceled', 'incomplete_expired'], true)) {
    fwrite(STDERR, "Cette entreprise paie déjà par Stripe : résiliez d'abord son abonnement.\n");
    exit(1);
}
echo $e['nom'] . ' : ' . $e['forfait'] . ' (' . $e['mode'] . ") devient $forfait, $chauffeurs chauffeurs, jusqu'au " . $fin->format('d/m/Y') . ".\n";
if (!isset($options['appliquer'])) {
    exit("Simulation. Ajoutez --appliquer pour enregistrer.\n");
}
$pdo->prepare(
    "UPDATE abonnements SET forfait = ?, chauffeurs_max = ?, mode = 'manuel', debut_le = NOW(), fin_le = ?,
     impaye_depuis = NULL, rappel_echeance_15_le = NULL, rappel_echeance_3_le = NULL WHERE entreprise_id = ?"
)->execute([$forfait, $chauffeurs, $fin->format('Y-m-d 23:59:59'), $e['id']]);
echo "Enregistré.\n";
