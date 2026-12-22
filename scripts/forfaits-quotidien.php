<?php
declare(strict_types=1);

/**
 * Tâche quotidienne des forfaits, relançable le même jour sans double envoi.
 * Usage : php scripts/forfaits-quotidien.php              (la suppression reste simulée)
 *         php scripts/forfaits-quotidien.php --supprimer  (supprime au plus 5 essais abandonnés)
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Services\Factures\Facturation;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Support\Database;

$supprimer = in_array('--supprimer', $argv, true);
$pdo = Database::get(Config::all());
$courriels = new Courriels($pdo);
$erreurs = 0;

$lignes = static function (string $sql, array $valeurs = []) use ($pdo): array {
    $requete = $pdo->prepare($sql);
    $requete->execute($valeurs);

    return $requete->fetchAll(\PDO::FETCH_ASSOC);
};

/** Écrit à tous les administrateurs et note le rappel seulement si au moins un e-mail est parti. */
$rappeler = static function (string $entrepriseId, array $colonnes, string $sujet, string $titre, string $phrase, array $details) use ($pdo, $courriels, &$erreurs): void {
    $parti = false;
    foreach ($courriels->admins($entrepriseId) as $admin) {
        $parti = $courriels->envoyer((string) $admin['email'], $sujet, $titre, $phrase, $details) || $parti;
    }
    if (!$parti) {
        $erreurs++;
        echo "Rappel non envoyé ($sujet) pour $entrepriseId.\n";

        return;
    }
    $maj = implode(', ', array_map(static fn (string $c): string => "$c = NOW()", $colonnes));
    $pdo->prepare("UPDATE abonnements SET $maj WHERE entreprise_id = ?")->execute([$entrepriseId]);
    echo "Rappel envoyé ($sujet) pour $entrepriseId.\n";
};

// 1. Essai : jours 10 et 13, puis la fin.
$duree = CatalogueForfaits::DUREE_ESSAI_JOURS;
foreach ($lignes("SELECT * FROM abonnements WHERE forfait = 'essai' AND desactive_le IS NULL AND fin_le > debut_le + INTERVAL 1 MINUTE") as $a) {
    $id = (string) $a['entreprise_id'];
    $fin = strtotime((string) $a['fin_le']);
    $details = [['Fin de l’essai', Courriels::date((string) $a['fin_le'])]];
    if ($fin > time()) {
        if ($a['rappel_j13_le'] === null && time() >= $fin - 86400) {
            $rappeler($id, ['rappel_j13_le', 'rappel_j10_le'], 'Votre essai se termine demain', 'Plus qu’un jour d’essai.', 'Choisissez un forfait pour continuer sans interruption. Sans forfait, l’application passe en consultation seule.', $details);
        } elseif ($a['rappel_j10_le'] === null && time() >= $fin - ($duree - 10) * 86400) {
            $rappeler($id, ['rappel_j10_le'], 'Votre essai se termine bientôt', 'Votre essai avance.', 'Choisissez un forfait avant la fin pour continuer sans interruption.', $details);
        }
    } elseif ($a['rappel_fin_le'] === null && $fin > time() - 7 * 86400) {
        $rappeler($id, ['rappel_fin_le'], 'Votre essai est terminé', 'Essai terminé.', 'Vos données sont gardées : consultation et export restent ouverts. Choisissez un forfait pour reprendre.', $details);
    }
}

// 2. Forfaits manuels et offerts : 15 et 3 jours avant la fin.
foreach ($lignes("SELECT * FROM abonnements WHERE forfait <> 'interne' AND mode IN ('offert','manuel') AND desactive_le IS NULL AND fin_le > NOW()") as $a) {
    $id = (string) $a['entreprise_id'];
    $fin = strtotime((string) $a['fin_le']);
    $details = [['Forfait', CatalogueForfaits::nom((string) $a['forfait'])], ['Jusqu’au', Courriels::date((string) $a['fin_le'])]];
    if ($a['rappel_echeance_3_le'] === null && time() >= $fin - 3 * 86400) {
        $rappeler($id, ['rappel_echeance_3_le', 'rappel_echeance_15_le'], 'Votre forfait se termine dans 3 jours', 'Plus que quelques jours.', 'Aucun paiement ne démarre tout seul. Choisissez un forfait pour continuer.', $details);
    } elseif ($a['rappel_echeance_15_le'] === null && time() >= $fin - 15 * 86400) {
        $rappeler($id, ['rappel_echeance_15_le'], 'Votre forfait se termine dans 15 jours', 'La fin approche.', 'Aucun paiement ne démarre tout seul. Choisissez un forfait pour continuer.', $details);
    }
}

// 3. Rapprochement Stripe : abonnements relus, factures payées sans facture chez nous créées.
$stripe = AbonnementStripe::depuisConfig($pdo);
if ($stripe->stripe->refus() === null) {
    $factures = new Facturation($pdo, $stripe);
    foreach ($lignes('SELECT entreprise_id, stripe_client, stripe_abonnement, stripe_statut, impaye_depuis, desactive_motif FROM abonnements WHERE stripe_client IS NOT NULL') as $a) {
        try {
            // Un abonnement arrêté est relu aussi s'il attend un paiement (webhook perdu).
            $attendu = !empty($a['impaye_depuis']) || $a['desactive_motif'] === 'paiement';
            if (!empty($a['stripe_abonnement']) && ($attendu || !in_array($a['stripe_statut'], ['canceled', 'incomplete_expired'], true))) {
                $stripe->synchroniser((string) $a['stripe_abonnement']);
            }
            foreach ($stripe->stripe->get('/v1/invoices', ['customer' => $a['stripe_client'], 'status' => 'paid', 'limit' => 24])['data'] ?? [] as $invoice) {
                if ((int) $invoice['total'] <= 0) {
                    continue;
                }
                $connue = $lignes("SELECT statut FROM factures WHERE stripe_facture = ?", [$invoice['id']]);
                if ($connue === []) {
                    echo 'Facture Stripe payée sans facture chez nous : ' . $invoice['id'] . "\n";
                }
                if ($connue === [] || $connue[0]['statut'] !== 'payee') {
                    $factures->depuisStripe((string) $invoice['id']);
                }
            }
        } catch (\Throwable $e) {
            $erreurs++;
            echo 'Rapprochement en échec pour ' . $a['entreprise_id'] . ' : ' . $e->getMessage() . "\n";
        }
    }
} else {
    echo "Stripe non configuré : rapprochement ignoré.\n";
}

// 4. Factures non envoyées.
$facturation = new Facturation($pdo, $stripe);
foreach ($lignes('SELECT id, numero FROM factures WHERE envoyee_le IS NULL AND entreprise_id IS NOT NULL') as $f) {
    echo 'Facture ' . $f['numero'] . ($facturation->envoyer((string) $f['id']) ? " envoyée.\n" : " toujours non envoyée.\n");
}

// 5. Essais abandonnés : rappel au jour 38, suppression au jour 45.
$conditions = "a.forfait = 'essai' AND a.desactive_le IS NULL AND a.stripe_abonnement IS NULL
    AND NOT EXISTS (SELECT 1 FROM factures f WHERE f.entreprise_id = a.entreprise_id)
    AND NOT EXISTS (SELECT 1 FROM utilisateurs u WHERE u.entreprise_id = a.entreprise_id AND u.proprietaire = 1)";
foreach ($lignes("SELECT a.entreprise_id, a.fin_le FROM abonnements a WHERE $conditions AND a.rappel_suppression_le IS NULL AND a.fin_le < NOW() - INTERVAL 24 DAY") as $a) {
    $rappeler(
        (string) $a['entreprise_id'],
        ['rappel_suppression_le'],
        'Vos données seront supprimées dans 7 jours',
        'Exportez votre historique.',
        'Vos données seront supprimées dans 7 jours. Exportez votre historique.',
        [['Essai terminé le', Courriels::date((string) $a['fin_le'])]]
    );
}

$aSupprimer = "$conditions AND a.fin_le < NOW() - INTERVAL 30 DAY AND a.rappel_suppression_le < NOW() - INTERVAL 6 DAY";
$tables = array_column($lignes(
    "SELECT c.TABLE_NAME AS t FROM information_schema.COLUMNS c JOIN information_schema.TABLES x
       ON x.TABLE_SCHEMA = c.TABLE_SCHEMA AND x.TABLE_NAME = c.TABLE_NAME AND x.TABLE_TYPE = 'BASE TABLE'
     WHERE c.TABLE_SCHEMA = DATABASE() AND c.COLUMN_NAME = 'entreprise_id'
       AND c.TABLE_NAME NOT IN ('factures', 'administration_journal')"
), 't');
$racine = dirname(__DIR__) . '/storage/medias';

foreach ($lignes("SELECT a.entreprise_id, e.nom FROM abonnements a JOIN entreprises e ON e.id = a.entreprise_id WHERE $aSupprimer ORDER BY a.fin_le LIMIT 5") as $e) {
    $id = (string) $e['entreprise_id'];
    if (!$supprimer) {
        echo "Simulation : « {$e['nom']} » ($id) serait supprimée. Ajoutez --supprimer.\n";
        continue;
    }
    $pdo->beginTransaction();
    try {
        // Conditions relues sous verrou juste avant la suppression.
        if ($lignes("SELECT a.entreprise_id FROM abonnements a WHERE a.entreprise_id = ? AND $aSupprimer FOR UPDATE", [$id]) === []) {
            $pdo->rollBack();
            continue;
        }
        $chemins = array_column($lignes('SELECT chemin FROM medias WHERE entreprise_id = ? AND chemin IS NOT NULL', [$id]), 'chemin');
        $pdo->prepare('DELETE FROM livraisons WHERE entreprise_id = ?')->execute([$id]);
        $pdo->prepare('DELETE FROM entreprises WHERE id = ?')->execute([$id]);
        foreach ($tables as $table) {
            $pdo->prepare('DELETE FROM `' . str_replace('`', '', (string) $table) . '` WHERE entreprise_id = ?')->execute([$id]);
        }
        $pdo->prepare("INSERT INTO administration_journal (auteur_nom, action, entreprise_id, apres) VALUES ('Tâche quotidienne', 'entreprise.supprimee', ?, ?)")
            ->execute([$id, json_encode(['texte' => 'Essai abandonné supprimé'], JSON_UNESCAPED_UNICODE)]);
        $pdo->commit();
    } catch (\Throwable $erreur) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        $erreurs++;
        echo "Suppression en échec pour $id : " . $erreur->getMessage() . "\n";
        continue;
    }
    // Après la validation : les photos, seulement si le chemin reste dans le dossier des médias.
    $base = realpath($racine);
    foreach ($chemins as $relatif) {
        $fichier = realpath($racine . '/' . ltrim(str_replace('\\', '/', (string) $relatif), '/'));
        if ($base === false || $fichier === false || !str_starts_with($fichier, $base . DIRECTORY_SEPARATOR)) {
            continue;
        }
        foreach ([$fichier, \PrimeLogistics\Services\Livraison\MiniatureMedia::cheminMiniature($fichier)] as $cible) {
            if (is_file($cible)) {
                @unlink($cible);
            }
        }
    }
    echo "« {$e['nom']} » supprimée.\n";
}

// 6. Inscriptions et liens expirés depuis plus de 7 jours.
$pdo->exec('DELETE FROM inscriptions WHERE expire_le < NOW() - INTERVAL 7 DAY');
$pdo->exec('DELETE FROM liens_mdp WHERE expire_le < NOW() - INTERVAL 7 DAY');

echo $erreurs === 0 ? "Terminé.\n" : "Terminé avec $erreurs erreur(s).\n";
exit($erreurs === 0 ? 0 : 1);
