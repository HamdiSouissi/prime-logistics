<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PDO;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Services\Livraison\MiniatureMedia;
use PrimeLogistics\Support\Logger;

/**
 * V1.3.x — suppression d'éléments de l'Historique (tournée ou affectation).
 *
 * Tout se fait dans UNE transaction : tournée, arrêts, pauses, événements,
 * affectation liée et notifications de cette affectation. Un id introuvable
 * (déjà supprimé ou autre entreprise) est ignoré et compté sans faire échouer
 * le lot. La notification « supprimée » du chauffeur est envoyée APRÈS le
 * commit, comme planning.unassign, et son échec n'annule pas la suppression.
 * Une tournée type ponctuelle n'est supprimée que si plus rien ne la référence.
 *
 * V1.3.x : chaque tournée et chaque affectation supprimées sont aussi inscrites
 * dans `elements_supprimes` (même transaction) pour que la synchronisation du
 * téléphone ne puisse jamais les recréer. Si la migration 019 n'est pas appliquée,
 * la suppression continue normalement, sans enregistrement.
 */
final class SuppressionHistoriqueService
{
    /** null = pas encore vérifié ; false = table `elements_supprimes` absente. */
    private ?bool $tableSupprimes = null;

    /** Chemins relatifs (storage/medias) des fichiers à effacer après le commit. @var list<string> */
    private array $fichiersASupprimer = [];

    public function __construct(
        private readonly PDO $pdo,
        private readonly string $entrepriseId
    ) {
    }

    /**
     * @param list<array{type?: mixed, id?: mixed}> $elements
     * @return array{supprimees: int, introuvables: int, chauffeurs_prevenus: int, protegees: int}
     */
    public function supprimer(array $elements): array
    {
        $this->fichiersASupprimer = [];
        $protegees = 0;
        $aujourdhui = StatutTourneeService::aujourdhuiParis();
        $supprimees = 0;
        $introuvables = 0;
        /** @var array<string, true> $typesTouches */
        $typesTouches = [];
        /** @var list<array{chauffeur_id: string, affectation_id: ?string, date: string, nom: string}> $notifications */
        $notifications = [];
        /** @var array<string, true> $traites */
        $traites = [];

        $this->pdo->beginTransaction();
        try {
            foreach ($elements as $element) {
                if (!is_array($element)) {
                    $introuvables++;
                    continue;
                }
                $type = is_string($element['type'] ?? null) ? $element['type'] : '';
                $id = is_string($element['id'] ?? null) ? trim($element['id']) : '';
                if ($id === '' || ($type !== 'tournee' && $type !== 'affectation')) {
                    $introuvables++;
                    continue;
                }
                $cle = $type . ':' . $id;
                if (isset($traites[$cle])) {
                    continue;
                }
                $traites[$cle] = true;

                if ($type === 'tournee') {
                    $tournee = $this->tournee($id);
                    if ($tournee === null) {
                        $introuvables++;
                        continue;
                    }
                    if ($this->estProtegee((string) $tournee['id'])) {
                        $protegees++;
                        continue;
                    }
                    $this->supprimerTournee($tournee, $aujourdhui, $typesTouches, $notifications);
                    $supprimees++;
                    continue;
                }

                $affectation = $this->affectation($id);
                if ($affectation === null) {
                    $introuvables++;
                    continue;
                }
                // Une affectation encore liée à une tournée se traite comme la tournée.
                $liees = $this->tourneesDeAffectation($id);
                $supprimeeIci = false;
                foreach ($liees as $tournee) {
                    if ($this->estProtegee((string) $tournee['id'])) {
                        $protegees++;
                        continue;
                    }
                    $this->supprimerTournee($tournee, $aujourdhui, $typesTouches, $notifications);
                    $supprimeeIci = true;
                }
                if ($liees !== []) {
                    if ($supprimeeIci) {
                        $supprimees++;
                    }
                    continue;
                }
                $this->supprimerAffectation($id);
                $supprimees++;
                $this->notifierSiNecessaire($affectation, null, $aujourdhui, $notifications);
                $typeId = is_string($affectation['tournee_type_id'] ?? null) ? $affectation['tournee_type_id'] : '';
                if ($typeId !== '' && !empty($affectation['ponctuelle'])) {
                    $typesTouches[$typeId] = true;
                }
            }

            foreach (array_keys($typesTouches) as $tourneeTypeId) {
                $this->nettoyerTourneeTypePonctuelle($tourneeTypeId);
            }

            $this->pdo->commit();
        } catch (\Throwable $error) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            $this->fichiersASupprimer = [];
            throw $error;
        }

        $this->effacerFichiers();

        $chauffeursPrevenus = 0;
        foreach ($notifications as $notification) {
            try {
                (new NotificationService(new NotificationsRepository($this->pdo, $this->entrepriseId)))
                    ->notifier(
                        $notification['chauffeur_id'],
                        'supprimee',
                        $notification['affectation_id'],
                        $notification['date'],
                        $notification['nom']
                    );
                $chauffeursPrevenus++;
            } catch (\Throwable $e) {
                (new Logger(__DIR__ . '/../../storage/logs'))->log('error', 'historique.supprimer : échec notification post-commit', [
                    'type' => get_class($e),
                    'message' => $e->getMessage(),
                ]);
            }
        }

        return [
            'supprimees' => $supprimees,
            'introuvables' => $introuvables,
            'chauffeurs_prevenus' => $chauffeursPrevenus,
            'protegees' => $protegees,
        ];
    }

    /** Vrai si la tournée porte une livraison signée (verrouillée) ou un chargement validé. */
    private function estProtegee(string $tourneeId): bool
    {
        $liv = $this->pdo->prepare(
            "SELECT l.id FROM livraisons l
             JOIN arrets a ON a.id = l.arret_id
             WHERE a.tournee_id = ? AND l.entreprise_id = ? AND l.statut = 'verrouillee'
             FOR UPDATE"
        );
        $liv->execute([$tourneeId, $this->entrepriseId]);
        if ($liv->fetchColumn() !== false) {
            return true;
        }
        $charg = $this->pdo->prepare(
            "SELECT id FROM chargements WHERE tournee_id = ? AND entreprise_id = ? AND statut = 'valide' FOR UPDATE"
        );
        $charg->execute([$tourneeId, $this->entrepriseId]);
        if ($charg->fetchColumn() !== false) {
            return true;
        }
        // V1.7.0.3 : une tournée qui porte un signalement se garde.
        if (!\PrimeLogistics\Repositories\SignalementsRepository::tablePresente($this->pdo)) {
            return false;
        }
        $signal = $this->pdo->prepare('SELECT id FROM signalements WHERE tournee_id = ? AND entreprise_id = ? FOR UPDATE');
        $signal->execute([$tourneeId, $this->entrepriseId]);

        return $signal->fetchColumn() !== false;
    }

    /** Supprime les lignes `medias` de la tournée (livraisons et chargement) et retient leurs fichiers. */
    private function supprimerMedias(string $tourneeId): void
    {
        $condition = 'entreprise_id = ? AND (
                livraison_id IN (SELECT l.id FROM livraisons l JOIN arrets a ON a.id = l.arret_id
                                 WHERE a.tournee_id = ? AND l.entreprise_id = ?)
                OR chargement_id IN (SELECT c.id FROM chargements c WHERE c.tournee_id = ? AND c.entreprise_id = ?)
            )';
        $params = [$this->entrepriseId, $tourneeId, $this->entrepriseId, $tourneeId, $this->entrepriseId];
        $select = $this->pdo->prepare('SELECT chemin FROM medias WHERE ' . $condition);
        $select->execute($params);
        foreach ($select->fetchAll(PDO::FETCH_COLUMN) as $chemin) {
            if (is_string($chemin) && $chemin !== '') {
                $this->fichiersASupprimer[] = $chemin;
            }
        }
        $this->pdo->prepare('DELETE FROM medias WHERE ' . $condition)->execute($params);
    }

    /** Après le commit : efface les fichiers (et miniatures) ; un échec n'annule rien. */
    private function effacerFichiers(): void
    {
        $racine = dirname(__DIR__, 2) . '/storage/medias';
        foreach (array_unique($this->fichiersASupprimer) as $relatif) {
            $relatif = str_replace('\\', '/', $relatif);
            if (str_contains($relatif, '..')) {
                continue;
            }
            $chemin = $racine . '/' . ltrim($relatif, '/');
            foreach ([$chemin, MiniatureMedia::cheminMiniature($chemin)] as $fichier) {
                if (is_file($fichier)) {
                    @unlink($fichier);
                }
            }
        }
        $this->fichiersASupprimer = [];
    }

    /** @return array<string, mixed>|null */
    private function tournee(string $id): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT t.id, t.affectation_id, t.tournee_type_id, t.chauffeur_id, t.date, t.statut, t.fin_reelle,
                    t.tournee_type_nom, ' . \PrimeLogistics\Repositories\TourneesRepository::SQL_NOM . ' AS type_nom, tt.ponctuelle
             FROM tournees t
             LEFT JOIN tournees_types tt ON tt.id = t.tournee_type_id AND tt.entreprise_id = t.entreprise_id
             WHERE t.entreprise_id = ? AND t.id = ?'
        );
        $stmt->execute([$this->entrepriseId, $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    /** @return array<string, mixed>|null */
    private function affectation(string $id): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT a.id, a.date, a.tournee_type_id, a.chauffeur_id, a.statut, tt.nom AS type_nom, tt.ponctuelle
             FROM affectations a
             LEFT JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.id = ?'
        );
        $stmt->execute([$this->entrepriseId, $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    /** @return list<array<string, mixed>> */
    private function tourneesDeAffectation(string $affectationId): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT t.id, t.affectation_id, t.tournee_type_id, t.chauffeur_id, t.date, t.statut, t.fin_reelle,
                    t.tournee_type_nom, ' . \PrimeLogistics\Repositories\TourneesRepository::SQL_NOM . ' AS type_nom, tt.ponctuelle
             FROM tournees t
             LEFT JOIN tournees_types tt ON tt.id = t.tournee_type_id AND tt.entreprise_id = t.entreprise_id
             WHERE t.entreprise_id = ? AND t.affectation_id = ?
             ORDER BY t.cree_le ASC'
        );
        $stmt->execute([$this->entrepriseId, $affectationId]);

        /** @var list<array<string, mixed>> $rows */
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return $rows;
    }

    /**
     * Supprime une tournée et ses dépendances, puis son affectation si elle n'est
     * plus utilisée.
     *
     * @param array<string, mixed> $tournee
     * @param array<string, true> $typesTouches
     * @param list<array{chauffeur_id: string, affectation_id: ?string, date: string, nom: string}> $notifications
     */
    private function supprimerTournee(
        array $tournee,
        string $aujourdhui,
        array &$typesTouches,
        array &$notifications
    ): void {
        $id = (string) $tournee['id'];
        $affectationId = is_string($tournee['affectation_id'] ?? null) ? $tournee['affectation_id'] : '';

        $this->supprimerMedias($id);
        $this->pdo->prepare('DELETE FROM evenements WHERE entreprise_id = ? AND tournee_id = ?')
            ->execute([$this->entrepriseId, $id]);
        $this->pdo->prepare('DELETE FROM pauses WHERE entreprise_id = ? AND tournee_id = ?')
            ->execute([$this->entrepriseId, $id]);
        $this->pdo->prepare('DELETE FROM arrets WHERE entreprise_id = ? AND tournee_id = ?')
            ->execute([$this->entrepriseId, $id]);
        $this->pdo->prepare('DELETE FROM tournees WHERE entreprise_id = ? AND id = ?')
            ->execute([$this->entrepriseId, $id]);
        $this->memoriserSuppression('tournee', $id);

        if ($affectationId !== '' && $this->tourneesDeAffectation($affectationId) === []) {
            $this->supprimerAffectation($affectationId);
        }

        $typeId = is_string($tournee['tournee_type_id'] ?? null) ? $tournee['tournee_type_id'] : '';
        if ($typeId !== '' && !empty($tournee['ponctuelle'])) {
            $typesTouches[$typeId] = true;
        }

        $this->notifierSiNecessaire($tournee, $affectationId !== '' ? $affectationId : null, $aujourdhui, $notifications);
    }

    /**
     * @param array<string, mixed> $ligne
     * @param list<array{chauffeur_id: string, affectation_id: ?string, date: string, nom: string}> $notifications
     */
    private function notifierSiNecessaire(
        array $ligne,
        ?string $affectationId,
        string $aujourdhui,
        array &$notifications
    ): void {
        $chauffeurId = is_string($ligne['chauffeur_id'] ?? null) ? $ligne['chauffeur_id'] : '';
        $date = is_string($ligne['date'] ?? null) ? $ligne['date'] : '';
        $terminee = (string) ($ligne['statut'] ?? '') === 'terminee' || ($ligne['fin_reelle'] ?? null) !== null;
        if ($chauffeurId === '' || $date === '' || $date < $aujourdhui || $terminee) {
            return;
        }
        $nom = trim((string) ($ligne['type_nom'] ?? ''));
        if ($nom === '') {
            $nom = trim((string) ($ligne['tournee_type_nom'] ?? ''));
        }
        $notifications[] = [
            'chauffeur_id' => $chauffeurId,
            'affectation_id' => $affectationId,
            'date' => $date,
            'nom' => $nom !== '' ? $nom : 'Tournée',
        ];
    }

    /** Supprime une affectation et ses notifications (entreprise uniquement). */
    private function supprimerAffectation(string $id): void
    {
        $this->pdo->prepare('DELETE FROM notifications WHERE entreprise_id = ? AND affectation_id = ?')
            ->execute([$this->entrepriseId, $id]);
        $this->pdo->prepare('DELETE FROM affectations WHERE entreprise_id = ? AND id = ?')
            ->execute([$this->entrepriseId, $id]);
        $this->memoriserSuppression('affectation', $id);
    }

    /**
     * Inscrit un élément supprimé pour que SyncService refuse de le recréer.
     * Silencieux si la migration 019 n'est pas appliquée : une suppression ne doit
     * jamais échouer faute de cette table.
     */
    private function memoriserSuppression(string $type, string $id): void
    {
        if ($id === '' || !$this->tableSupprimesExiste()) {
            return;
        }
        try {
            $this->pdo->prepare(
                'INSERT IGNORE INTO elements_supprimes (entreprise_id, type, element_id, supprime_le)
                 VALUES (?, ?, ?, NOW())'
            )->execute([$this->entrepriseId, $type, $id]);
        } catch (\Throwable $e) {
            // Table disparue ou schéma inattendu : on continue la suppression.
            $this->tableSupprimes = false;
            (new Logger(__DIR__ . '/../../storage/logs'))->log('error', 'historique.supprimer : élément non mémorisé', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
    }

    /** Vrai si la table `elements_supprimes` existe (migration 019 appliquée). */
    private function tableSupprimesExiste(): bool
    {
        if ($this->tableSupprimes !== null) {
            return $this->tableSupprimes;
        }
        try {
            $stmt = $this->pdo->prepare(
                'SELECT COUNT(*) FROM information_schema.TABLES
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?'
            );
            $stmt->execute(['elements_supprimes']);
            $this->tableSupprimes = (int) $stmt->fetchColumn() > 0;
        } catch (\Throwable) {
            $this->tableSupprimes = false;
        }

        return $this->tableSupprimes;
    }

    /** Même règle que tourneelibre.supprimer : jamais une tournée type normale. */
    private function nettoyerTourneeTypePonctuelle(string $tourneeTypeId): void
    {
        $affStmt = $this->pdo->prepare(
            'SELECT COUNT(*) FROM affectations WHERE entreprise_id = ? AND tournee_type_id = ?'
        );
        $affStmt->execute([$this->entrepriseId, $tourneeTypeId]);
        $tourStmt = $this->pdo->prepare(
            'SELECT COUNT(*) FROM tournees WHERE entreprise_id = ? AND tournee_type_id = ?'
        );
        $tourStmt->execute([$this->entrepriseId, $tourneeTypeId]);

        if ((int) $affStmt->fetchColumn() === 0 && (int) $tourStmt->fetchColumn() === 0) {
            $this->pdo->prepare('DELETE FROM tournees_types WHERE entreprise_id = ? AND id = ? AND ponctuelle = 1')
                ->execute([$this->entrepriseId, $tourneeTypeId]);
        }
    }
}
