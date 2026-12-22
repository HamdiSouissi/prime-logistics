<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Forfaits;

use PrimeLogistics\Support\Logger;

/**
 * État d'un abonnement : le statut est calculé à chaque lecture, jamais stocké.
 * Une entreprise sans ligne `abonnements` est « interne » (jamais limitée).
 */
final class ForfaitService
{
    public const TOLERANCE_PAIEMENT_JOURS = 7;
    public const TOLERANCE_MANUEL_JOURS = 15;

    public function __construct(private readonly \PDO $pdo)
    {
    }

    /** Ligne « interne » utilisée quand l'entreprise n'a pas (encore) d'abonnement. */
    public static function ligneInterne(string $entrepriseId): array
    {
        return [
            'entreprise_id' => $entrepriseId,
            'forfait' => 'interne',
            'mode' => 'aucun',
            'fin_le' => null,
            'desactive_le' => null,
            'chauffeurs_max' => null,
        ];
    }

    /** Ligne brute ; `$verrou` = SELECT … FOR UPDATE (à appeler dans une transaction). */
    public function ligne(string $entrepriseId, bool $verrou = false): array
    {
        try {
            $statement = $this->pdo->prepare(
                'SELECT * FROM abonnements WHERE entreprise_id = ?' . ($verrou ? ' FOR UPDATE' : '')
            );
            $statement->execute([$entrepriseId]);
            $ligne = $statement->fetch(\PDO::FETCH_ASSOC);
        } catch (\PDOException $erreur) {
            if (!self::schemaAbsent($erreur)) {
                throw $erreur; // Interblocage, coupure… : jamais un accès illimité par erreur.
            }

            return self::ligneInterne($entrepriseId); // Migration 025 pas encore passée.
        }
        if ($ligne === false) {
            self::journaliserSansLigne($entrepriseId);

            return self::ligneInterne($entrepriseId);
        }

        return $ligne;
    }

    /** Table ou colonne absente (migration pas encore passée), et rien d'autre. */
    public static function schemaAbsent(\PDOException $erreur): bool
    {
        return in_array((int) ($erreur->errorInfo[1] ?? 0), [1146, 1054], true);
    }

    public static function journaliserSansLigne(string $entrepriseId): void
    {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('warning', 'Entreprise sans abonnement, traitée comme interne', [
            'entreprise' => $entrepriseId,
        ]);
    }

    /** actif, tolerance, lecture_seule ou desactivee. */
    public static function statut(array $ligne, ?\DateTimeImmutable $maintenant = null): string
    {
        if (!empty($ligne['desactive_le'])) {
            return 'desactivee';
        }
        $forfait = (string) ($ligne['forfait'] ?? 'interne');
        if ($forfait === 'interne') {
            return 'actif';
        }
        $maintenant ??= new \DateTimeImmutable();
        $fin = !empty($ligne['fin_le']) ? new \DateTimeImmutable((string) $ligne['fin_le']) : null;
        $mode = (string) ($ligne['mode'] ?? 'aucun');

        // Offre plus courte que la période déjà payée chez Stripe : l'accès reste jusqu'à son terme.
        if ($mode === 'offert' && in_array((string) ($ligne['stripe_statut'] ?? ''), ['active', 'trialing'], true)
            && (empty($ligne['resiliation_le']) || new \DateTimeImmutable((string) $ligne['resiliation_le']) > $maintenant)
        ) {
            return 'actif';
        }

        if ($forfait === 'essai' || $mode === 'offert' || $mode === 'aucun') {
            return $fin === null || $fin > $maintenant ? 'actif' : 'lecture_seule';
        }
        if ($mode === 'manuel') {
            if ($fin === null || $fin > $maintenant) {
                return 'actif';
            }

            return $fin->modify('+' . self::TOLERANCE_MANUEL_JOURS . ' days') > $maintenant ? 'tolerance' : 'lecture_seule';
        }

        // Stripe : Stripe décide ; la fin de période ne coupe pas seule (webhook en retard).
        if (!empty($ligne['impaye_depuis'])) {
            $impaye = new \DateTimeImmutable((string) $ligne['impaye_depuis']);

            return $impaye->modify('+' . self::TOLERANCE_PAIEMENT_JOURS . ' days') > $maintenant ? 'tolerance' : 'lecture_seule';
        }
        if (in_array((string) ($ligne['stripe_statut'] ?? ''), ['canceled', 'unpaid', 'incomplete_expired'], true)
            && ($fin === null || $fin <= $maintenant)
        ) {
            return 'lecture_seule';
        }

        return 'actif';
    }

    /** Limites effectives : un forfait payant ou offert limite les chauffeurs à la quantité prévue. */
    public static function limites(array $ligne): array
    {
        $forfait = (string) ($ligne['forfait'] ?? 'interne');
        $limites = CatalogueForfaits::limites($forfait);
        if (in_array($forfait, CatalogueForfaits::PAYANTS, true) && !empty($ligne['chauffeurs_max'])) {
            $limites['chauffeurs'] = (int) $ligne['chauffeurs_max'];
        }

        return $limites;
    }

    /** Essai refusé parce que le SIREN l'avait déjà utilisé (fin égale au début). */
    public static function essaiRefuse(array $ligne): bool
    {
        return ($ligne['forfait'] ?? '') === 'essai'
            && !empty($ligne['fin_le']) && !empty($ligne['debut_le'])
            && strtotime((string) $ligne['fin_le']) <= strtotime((string) $ligne['debut_le']) + 60;
    }

    /** Résumé sans requête supplémentaire. */
    public static function resume(array $ligne): array
    {
        $forfait = (string) ($ligne['forfait'] ?? 'interne');
        $fin = !empty($ligne['fin_le']) ? (string) $ligne['fin_le'] : null;
        $joursRestants = null;
        if ($fin !== null) {
            $reste = strtotime($fin) - time();
            $joursRestants = $reste > 0 ? (int) ceil($reste / 86400) : 0;
        }
        $prevu = null;
        if (!empty($ligne['forfait_prevu']) && !empty($ligne['prevu_le'])) {
            $prevu = [
                'forfait' => (string) $ligne['forfait_prevu'],
                'nom' => CatalogueForfaits::nom((string) $ligne['forfait_prevu']),
                'periodicite' => $ligne['periodicite_prevue'] ?? null,
                'chauffeurs' => isset($ligne['chauffeurs_prevus']) ? (int) $ligne['chauffeurs_prevus'] : null,
                'le' => (string) $ligne['prevu_le'],
            ];
        }

        return [
            'code' => $forfait,
            'nom' => CatalogueForfaits::nom($forfait),
            'statut' => self::statut($ligne),
            'finLe' => $fin,
            'joursRestants' => $joursRestants,
            'limites' => self::limites($ligne),
            'fonctions' => CatalogueForfaits::fonctions($forfait),
            'prevu' => $prevu,
            'facturation' => [
                'periodicite' => $ligne['periodicite'] ?? null,
                'chauffeurs' => isset($ligne['chauffeurs_max']) ? (int) $ligne['chauffeurs_max'] : null,
                'mode' => (string) ($ligne['mode'] ?? 'aucun'),
                'moyenPaiement' => $ligne['moyen_paiement'] ?? null,
                'resiliationLe' => $ligne['resiliation_le'] ?? null,
                'fondateur' => !empty($ligne['fondateur']),
                'abonnementStripe' => !empty($ligne['stripe_abonnement'])
                    && !in_array((string) ($ligne['stripe_statut'] ?? ''), ['canceled', 'incomplete_expired'], true),
                'impayeDepuis' => $ligne['impaye_depuis'] ?? null,
            ],
            'essaiRefuse' => self::essaiRefuse($ligne),
            'prolonge' => !empty($ligne['prolonge']),
            'desactive' => !empty($ligne['desactive_le']) ? [
                'le' => (string) $ligne['desactive_le'],
                'motif' => $ligne['desactive_motif'] ?? 'autre',
                'message' => $ligne['desactive_message'] ?? null,
            ] : null,
        ];
    }

    /** Consommation actuelle de l'entreprise. @return array<string, int> */
    public function usage(string $entrepriseId, array $ligne): array
    {
        $statement = $this->pdo->prepare(
            "SELECT
                COALESCE(SUM(role = 'chauffeur'), 0) AS chauffeurs,
                COALESCE(SUM(role <> 'chauffeur'), 0) AS comptes_bureau
             FROM utilisateurs WHERE entreprise_id = ? AND actif = 1"
        );
        $statement->execute([$entrepriseId]);
        $comptes = $statement->fetch(\PDO::FETCH_ASSOC) ?: [];
        $points = $this->pdo->prepare('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ? AND archive = 0');
        $points->execute([$entrepriseId]);

        return [
            'chauffeurs' => (int) ($comptes['chauffeurs'] ?? 0),
            'comptes_bureau' => (int) ($comptes['comptes_bureau'] ?? 0),
            'tournees' => (int) ($ligne['tournees_creees'] ?? 0),
            'points' => (int) $points->fetchColumn(),
        ];
    }

    /** `{ code, nom, statut, finLe, joursRestants, limites, usage, fonctions, prevu, facturation }`. */
    public function etat(string $entrepriseId, ?array $ligne = null): array
    {
        $ligne ??= $this->ligne($entrepriseId);
        $etat = self::resume($ligne);
        $etat['usage'] = $this->usage($entrepriseId, $ligne);
        $etat['facturation']['prelevementEnCours'] = $this->prelevementEnCours($entrepriseId, $ligne);

        return $etat;
    }

    private function prelevementEnCours(string $entrepriseId, array $ligne): bool
    {
        if (($ligne['mode'] ?? '') !== 'stripe') {
            return false;
        }
        $statement = $this->pdo->prepare(
            "SELECT statut FROM factures WHERE entreprise_id = ? AND type = 'facture' ORDER BY emise_le DESC LIMIT 1"
        );
        $statement->execute([$entrepriseId]);

        return $statement->fetchColumn() === 'en_cours';
    }

    /** Ce que reçoit un compte selon son rôle : le chauffeur et le préparateur ne voient ni prix ni consommation. */
    public static function pourRole(array $etat, string $role): array
    {
        if (in_array($role, ['admin', 'dispatcher'], true)) {
            if ($role === 'dispatcher') {
                $etat['facturation'] = null;
            }

            return $etat;
        }

        return [
            'statut' => $etat['statut'],
            'fonctions' => $etat['fonctions'],
            'limites' => ['arrets' => $etat['limites']['arrets'] ?? null],
        ];
    }

    /** Une tournée commencée et non terminée (aujourd'hui ou les deux jours précédents). */
    public function tourEnCours(string $entrepriseId, string $chauffeurId): bool
    {
        $statement = $this->pdo->prepare(
            'SELECT 1 FROM tournees WHERE entreprise_id = ? AND chauffeur_id = ?
             AND depart_reel IS NOT NULL AND fin_reelle IS NULL AND date >= DATE_SUB(CURDATE(), INTERVAL 2 DAY) LIMIT 1'
        );
        $statement->execute([$entrepriseId, $chauffeurId]);

        return $statement->fetchColumn() !== false;
    }
}
