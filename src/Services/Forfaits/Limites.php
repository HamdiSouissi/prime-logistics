<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Forfaits;

use PrimeLogistics\Repositories\Repository;

/**
 * Contrôle des limites dans la même transaction que l'écriture : la ligne
 * d'abonnement est verrouillée (FOR UPDATE), ce qui sérialise les créations.
 * Rien n'est jamais supprimé ni désactivé : seule la création est refusée.
 */
final class Limites
{
    /**
     * Exécute $travail(ligne verrouillée) dans une transaction. Une LimiteDepassee
     * levée pendant le travail annule tout.
     */
    public static function sousVerrou(\PDO $pdo, string $entrepriseId, callable $travail): mixed
    {
        return Repository::enTransaction($pdo, static function () use ($pdo, $entrepriseId, $travail): mixed {
            return $travail((new ForfaitService($pdo))->ligne($entrepriseId, true));
        });
    }

    /** À appeler après la création ou la modification d'un compte, dans la transaction. */
    public static function verifierComptes(\PDO $pdo, string $entrepriseId, array $ligne, string $role): void
    {
        $limites = ForfaitService::limites($ligne);
        $cle = $role === 'chauffeur' ? 'chauffeurs' : 'comptes_bureau';
        $max = $limites[$cle] ?? null;
        if ($max === null) {
            return;
        }
        $usage = (new ForfaitService($pdo))->usage($entrepriseId, $ligne);
        if ($usage[$cle] > $max) {
            throw new LimiteDepassee(
                $cle,
                $max,
                $usage[$cle] - 1,
                $cle === 'chauffeurs'
                    ? 'Votre forfait accepte ' . $max . ' chauffeur' . ($max > 1 ? 's' : '') . '.'
                    : 'Votre forfait accepte ' . $max . ($max > 1 ? ' comptes' : ' compte') . ' administrateur, dispatcher et préparateur.'
            );
        }
    }

    /** Décompte les tournées créées (supprimer une tournée ne rend pas le crédit). */
    public static function consommerTournees(\PDO $pdo, string $entrepriseId, array $ligne, int $nombre): void
    {
        if ($nombre <= 0) {
            return;
        }
        $max = ForfaitService::limites($ligne)['tournees'] ?? null;
        $deja = (int) ($ligne['tournees_creees'] ?? 0);
        if ($max !== null && $deja + $nombre > $max) {
            throw new LimiteDepassee(
                'tournees',
                $max,
                $deja,
                'Votre essai comprend ' . $max . ' tournées. Il vous en reste ' . max(0, $max - $deja) . '.'
            );
        }
        $pdo->prepare('UPDATE abonnements SET tournees_creees = tournees_creees + ? WHERE entreprise_id = ?')
            ->execute([$nombre, $entrepriseId]);
    }

    public static function verifierArrets(array $ligne, int $nombre): void
    {
        $max = ForfaitService::limites($ligne)['arrets'] ?? null;
        if ($max !== null && $nombre > $max) {
            throw new LimiteDepassee('arrets', $max, $nombre, 'Votre forfait accepte ' . $max . ' arrêts par tournée.');
        }
    }

    /** $ajout points nouveaux, contrôlés avant toute écriture (import refusé en entier). */
    public static function verifierPoints(\PDO $pdo, string $entrepriseId, array $ligne, int $ajout, bool $import = false, ?int $actuel = null): void
    {
        $max = ForfaitService::limites($ligne)['points'] ?? null;
        if ($max === null || $ajout <= 0) {
            return;
        }
        $actuel ??= (new ForfaitService($pdo))->usage($entrepriseId, $ligne)['points'];
        if ($actuel + $ajout <= $max) {
            return;
        }
        $reste = max(0, $max - $actuel);
        throw new LimiteDepassee(
            'points',
            $max,
            $actuel,
            $import
                ? 'Ce fichier ajoute ' . $ajout . ' point' . ($ajout > 1 ? 's' : '') . '. Il vous en reste ' . $reste . '.'
                : 'Votre forfait accepte ' . $max . ' points de livraison.'
        );
    }

    /** Première date d'historique consultable ; null = tout. Rien n'est effacé, seul l'affichage est borné. */
    public static function plancherHistorique(array $ligne): ?string
    {
        $mois = ForfaitService::limites($ligne)['historique_mois'] ?? null;

        return $mois === null ? null : (new \DateTimeImmutable('today'))->modify('-' . $mois . ' months')->format('Y-m-d');
    }

    /** Ligne verrouillée, pour les écritures déjà placées dans une transaction. */
    public static function verrou(\PDO $pdo, string $entrepriseId): array
    {
        return (new ForfaitService($pdo))->ligne($entrepriseId, true);
    }

    /** Ajout d'arrêts à une tournée : seul un dépassement qui augmente est refusé. */
    public static function verifierAjoutArrets(array $ligne, int $avant, int $apres): void
    {
        if ($apres > $avant) {
            self::verifierArrets($ligne, $apres);
        }
    }

    public static function nombrePoints(\PDO $pdo, string $entrepriseId): int
    {
        $statement = $pdo->prepare('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ? AND archive = 0');
        $statement->execute([$entrepriseId]);

        return (int) $statement->fetchColumn();
    }

    /** Nombre de points actifs d'une tournée type. */
    public static function arretsTourneeType(\PDO $pdo, string $tourneeTypeId): int
    {
        $statement = $pdo->prepare('SELECT COUNT(*) FROM tournees_types_lieux WHERE tournee_type_id = ? AND archive = 0');
        $statement->execute([$tourneeTypeId]);

        return (int) $statement->fetchColumn();
    }
}
