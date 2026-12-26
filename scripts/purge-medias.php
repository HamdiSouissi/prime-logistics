<?php
declare(strict_types=1);

/**
 * Purge automatique des photos et signatures expirées selon `entreprises.photos_conservation_j` (V1.4, Lot 11).
 * Conserve toujours les livraisons, leurs lignes et leurs réponses.
 *
 * Usage : php scripts/purge-medias.php [--name=prime_logistics_test] [--essai]
 * (ligne de commande uniquement ; refuse l'exécution web).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

use PrimeLogistics\Support\Database;

if (!function_exists('plPurgerMedias')) {
    /**
     * Supprime les fichiers et lignes `medias` plus anciens que la durée de conservation de chaque entreprise.
     *
     * @return array{fichiers: int, octets: int, lignes: int}
     */
    function plPurgerMedias(\PDO $pdo, string $mediaRacine, bool $essai = false): array
    {
        $fichiersSupprimes = 0;
        $octetsSupprimes = 0;
        $lignesSupprimees = 0;

        $entreprises = $pdo->query(
            'SELECT id, COALESCE(photos_conservation_j, 90) AS retention_j FROM entreprises'
        )->fetchAll(\PDO::FETCH_ASSOC);

        $racineReelle = is_dir($mediaRacine) ? realpath($mediaRacine) : false;

        // V1.7.0.3 : pour les tournées à conservation longue, les signatures suivent la durée des fiches ;
        // la photo d'un signalement pas encore clos n'est jamais effacée.
        $migration029 = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements'")->fetchColumn() > 0;
        $listeLongues = "'" . implode("', '", \PrimeLogistics\Services\Livraison\Activites::codesConservationLongue()) . "'"; // codes fixes du registre
        $filtre = !$migration029 ? '' : "
               AND NOT EXISTS (SELECT 1 FROM signalements s WHERE s.entreprise_id = medias.entreprise_id AND s.media_id = medias.id AND s.statut <> 'clos')
               AND NOT (medias.type = 'signature' AND EXISTS (
                   SELECT 1 FROM livraisons l JOIN arrets a ON a.id = l.arret_id JOIN tournees t ON t.id = a.tournee_id
                   JOIN entreprises e ON e.id = t.entreprise_id
                   WHERE l.id = medias.livraison_id AND t.activite IN ($listeLongues)
                     AND medias.pris_le >= DATE_SUB(NOW(), INTERVAL e.fiches_conservation_ans YEAR)))";
        $stmtSelect = $pdo->prepare(
            'SELECT id, chemin
             FROM medias
             WHERE entreprise_id = ?
               AND pris_le < DATE_SUB(NOW(), INTERVAL ? DAY)' . $filtre
        );
        $stmtDelete = $pdo->prepare('DELETE FROM medias WHERE entreprise_id = ? AND id = ?');

        foreach ($entreprises as $ent) {
            $entrepriseId = (string) $ent['id'];
            $retentionJ = max(1, (int) $ent['retention_j']);

            $stmtSelect->execute([$entrepriseId, $retentionJ]);
            $rows = $stmtSelect->fetchAll(\PDO::FETCH_ASSOC);

            foreach ($rows as $row) {
                $cheminRelatif = ltrim((string) ($row['chemin'] ?? ''), "/\\");
                $cible = $cheminRelatif !== '' ? ($mediaRacine . DIRECTORY_SEPARATOR . $cheminRelatif) : '';
                if ($cible !== '' && is_file($cible)) {
                    $cibleReelle = realpath($cible);
                    if ($cibleReelle !== false && $racineReelle !== false
                        && str_starts_with($cibleReelle, $racineReelle . DIRECTORY_SEPARATOR)) {
                        $taille = (int) (filesize($cibleReelle) ?: 0);
                        if ($essai || @unlink($cibleReelle)) {
                            $fichiersSupprimes++;
                            $octetsSupprimes += $taille;
                        }
                        // Perf : la miniature part avec l'original.
                        $mini = \PrimeLogistics\Services\Livraison\MiniatureMedia::cheminMiniature($cibleReelle);
                        if (is_file($mini)) {
                            $tailleMini = (int) (filesize($mini) ?: 0);
                            if ($essai || @unlink($mini)) {
                                $fichiersSupprimes++;
                                $octetsSupprimes += $tailleMini;
                            }
                        }
                    }
                }

                if (!$essai) {
                    $stmtDelete->execute([$entrepriseId, (string) $row['id']]);
                    $lignesSupprimees += $stmtDelete->rowCount();
                } else {
                    $lignesSupprimees++;
                }
            }
        }

        return [
            'fichiers' => $fichiersSupprimes,
            'octets' => $octetsSupprimes,
            'lignes' => $lignesSupprimees,
        ];
    }
}

if (!defined('PRIME_PURGE_GLOBALE')) {
    require __DIR__ . '/../src/bootstrap.php';

    $nameArg = '';
    $essai = false;
    foreach (array_slice($argv, 1) as $arg) {
        if (str_starts_with($arg, '--name=')) {
            $nameArg = substr($arg, 7);
        } elseif ($arg === '--essai') {
            $essai = true;
        }
    }

    $configPath = __DIR__ . '/../config/config.php';
    if (!is_file($configPath)) {
        fwrite(STDERR, "config/config.php absent.\n");
        exit(1);
    }
    $config = require $configPath;
    if (!Database::available($config)) {
        fwrite(STDERR, "Base de données non configurée.\n");
        exit(0);
    }

    $pdo = Database::get($config);
    if ($nameArg !== '') {
        if (preg_match('/^[A-Za-z0-9_]{1,64}$/', $nameArg) !== 1) {
            fwrite(STDERR, "Nom de base invalide : {$nameArg}\n");
            exit(1);
        }
        $pdo->exec('USE `' . str_replace('`', '', $nameArg) . '`');
    }
    $mediaRacine = dirname(__DIR__) . '/storage/medias';
    $res = plPurgerMedias($pdo, $mediaRacine, $essai);

    printf(
        "Purge médias (%s) — %d fichier(s), %d octet(s), %d ligne(s) en base%s.\n",
        $essai ? 'essai sans suppression' : 'effectuée',
        $res['fichiers'],
        $res['octets'],
        $res['lignes'],
        $essai ? ' (simulés)' : ''
    );
}
