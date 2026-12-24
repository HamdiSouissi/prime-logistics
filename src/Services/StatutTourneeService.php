<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Config;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\UnitesRepository;

/**
 * Cycle de vie des tournées (V1.3.x) : UNE seule fonction de changement de statut,
 * `changerStatut()`, utilisée par toutes les actions (départ, fin de tournée,
 * clôture automatique, filet de sécurité, réouverture de l'encadrement).
 *
 * Le statut est stocké en base sur la tournée (`tournees.statut`, migration 017)
 * et constitue la SEULE source de vérité lue par toutes les vues (planning,
 * historique admin/chauffeur, onglet Tournée, suivi en direct). Valeurs :
 * planifiee → preparee → en_cours → terminee. Aucun retour en arrière depuis
 * `terminee`, sauf réouverture explicite de l'encadrement (option $rouverture,
 * action tours.reopen).
 *
 * La date de fin est `tournees.fin_reelle` (DATETIME) : aucune colonne dupliquée.
 * L'affectation liée suit le statut de sa tournée dans la même transaction
 * (planning cohérent : prevue / en_cours / terminee).
 */
final class StatutTourneeService
{
    public const PLANIFIEE = 'planifiee';
    public const PREPAREE = 'preparee';
    public const EN_COURS = 'en_cours';
    public const TERMINEE = 'terminee';

    private const ORDRE = [
        self::PLANIFIEE => 0,
        self::PREPAREE => 1,
        self::EN_COURS => 2,
        self::TERMINEE => 3,
    ];

    /** Colonnes `tournees` annexes inscrites dans la liste blanche du changement de statut. */
    private const CHAMPS_AUTORISES = [
        'depart_reel', 'fin_reelle', 'incomplete', 'distance_m', 'conduite_s',
        'sur_place_s', 'pauses_s', 'retour_depot', 'duree_prevue_s', 'distance_prevue_m',
        'fin_prevue', 'derniere_lat', 'derniere_lng', 'derniere_position_le',
        'rouverte_le', 'rouverte_par',
    ];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly string $entrepriseId,
    ) {
    }

    /** Journée courante (AAAA-MM-JJ) en Europe/Paris — borne du filet de sécurité. */
    public static function aujourdhuiParis(): string
    {
        return (new \DateTimeImmutable('now', new \DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d');
    }

    /**
     * Change le statut d'une tournée dans une transaction (tournée + affectation
     * liée). Renvoie false si la tournée est introuvable, si la transition est
     * interdite, ou si elle porte déjà le statut demandé (idempotent).
     *
     * @param array<string, mixed> $champs    colonnes `tournees` annexes (clés de CHAMPS_AUTORISES)
     * @param bool                 $rouverture réouverture encadrement : autorise terminee → en_cours
     */
    public function changerStatut(string $idTournee, string $nouveauStatut, array $champs = [], bool $rouverture = false): bool
    {
        if (!isset(self::ORDRE[$nouveauStatut])) {
            throw new \InvalidArgumentException(sprintf('Statut de tournée inconnu : « %s ».', $nouveauStatut));
        }
        foreach (array_keys($champs) as $cle) {
            if (!in_array($cle, self::CHAMPS_AUTORISES, true)) {
                throw new \InvalidArgumentException(sprintf('Champ non autorisé sur une tournée : « %s ».', $cle));
            }
        }

        return Repository::enTransaction($this->pdo, function () use ($idTournee, $nouveauStatut, $champs, $rouverture): bool {
            $lecture = $this->pdo->prepare(
                'SELECT statut, affectation_id FROM tournees WHERE entreprise_id = ? AND id = ? FOR UPDATE'
            );
            $lecture->execute([$this->entrepriseId, $idTournee]);
            $tournee = $lecture->fetch(\PDO::FETCH_ASSOC);
            if ($tournee === false) {
                return false;
            }

            $actuel = (string) $tournee['statut'];
            if ($actuel === $nouveauStatut) {
                return false; // idempotent : la tournée porte déjà ce statut
            }
            // Aucun retour en arrière, sauf réouverture explicite de l'encadrement
            // (terminee → en_cours) ; « preparee » n'est jamais atteint côté serveur.
            if (self::ORDRE[$nouveauStatut] < self::ORDRE[$actuel]
                && !($rouverture && $actuel === self::TERMINEE && $nouveauStatut === self::EN_COURS)
            ) {
                return false;
            }

            $sets = ['statut = ?'];
            $params = [$nouveauStatut];
            foreach ($champs as $cle => $valeur) {
                $sets[] = $cle . ' = ?';
                $params[] = $valeur;
            }
            $this->pdo
                ->prepare('UPDATE tournees SET ' . implode(', ', $sets) . ' WHERE entreprise_id = ? AND id = ?')
                ->execute([...$params, $this->entrepriseId, $idTournee]);

            $this->refleterAffectation($tournee['affectation_id'], $nouveauStatut);

            // V1.7.0.1 : à la fin, les colis chargés non remis passent « à ramener » ; la réouverture les reprend.
            if (($nouveauStatut === self::TERMINEE || $actuel === self::TERMINEE) && UnitesRepository::tablePresente($this->pdo)) {
                $unites = new UnitesRepository($this->pdo, $this->entrepriseId);
                if ($nouveauStatut === self::TERMINEE) {
                    $unites->ramenerNonRemis($idTournee);
                } else {
                    $unites->reprendreNonRemis($idTournee);
                }
            }

            return true;
        });
    }

    /** L'affectation liée suit le statut de sa tournée (prevue / en_cours / terminee). */
    private function refleterAffectation(mixed $affectationId, string $statutTournee): void
    {
        if ($affectationId === null || $affectationId === '') {
            return;
        }
        $miroir = match ($statutTournee) {
            self::TERMINEE => 'terminee',
            self::EN_COURS => 'en_cours',
            default => 'prevue',
        };
        $this->pdo
            ->prepare('UPDATE affectations SET statut = ? WHERE entreprise_id = ? AND id = ?')
            ->execute([$miroir, $this->entrepriseId, (string) $affectationId]);
    }

    /**
     * Filet de sécurité (hébergement mutualisé, pas de cron) : appelé au chargement
     * du planning, de l'historique et de l'onglet Tournée. Clôture les tournées
     * antérieures à `$avantDate` (AAAA-MM-JJ, Europe/Paris) restées en_cours /
     * preparee :
     *  - tous les points réglés (fait / echec / saute) → terminee, incomplete = 0 ;
     *  - sinon → terminee, incomplete = 1 (badge « Incomplète » côté admin).
     * `fin_reelle` (= date_fin) = heure du dernier point validé, sinon le départ réel,
     * sinon l'heure courante. Renvoie le nombre de tournées clôturées.
     */
    public function cloturerPassees(string $avantDate): int
    {
        return Repository::enTransaction($this->pdo, function () use ($avantDate): int {
            $stmt = $this->pdo->prepare(
                "SELECT id, depart_reel FROM tournees
                  WHERE entreprise_id = ? AND date < ? AND statut IN ('en_cours', 'preparee')"
            );
            $stmt->execute([$this->entrepriseId, $avantDate]);
            $tournees = $stmt->fetchAll(\PDO::FETCH_ASSOC);

            $nb = 0;
            foreach ($tournees as $tournee) {
                $id = (string) $tournee['id'];
                $restants = $this->compteArrets($id, 'prevu');
                $fin = $this->derniereFinSurPlace($id)
                    ?? ($tournee['depart_reel'] !== null ? (string) $tournee['depart_reel'] : date('Y-m-d H:i:s'));
                $ok = $this->changerStatut($id, self::TERMINEE, [
                    'fin_reelle' => $fin,
                    'incomplete' => $restants > 0 ? 1 : 0,
                    // RGPD : la dernière position connue est effacée en fin de tournée.
                    'derniere_lat' => null,
                    'derniere_lng' => null,
                    'derniere_position_le' => null,
                ]);
                if ($ok) {
                    $nb += 1;
                }
            }

            return $nb;
        });
    }

    /**
     * Marque une tournée terminée comme « Incomplète » : un point est repassé
     * « prevu » après la clôture (annulation terrain reçue en retard). Sans effet
     * si la tournée n'est pas terminée.
     */
    public function marquerIncomplete(string $idTournee): void
    {
        $this->pdo
            ->prepare('UPDATE tournees SET incomplete = 1 WHERE entreprise_id = ? AND id = ? AND statut = ?')
            ->execute([$this->entrepriseId, $idTournee, self::TERMINEE]);
    }

    private function compteArrets(string $idTournee, string $statut): int
    {
        $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM arrets WHERE entreprise_id = ? AND tournee_id = ? AND statut = ?');
        $stmt->execute([$this->entrepriseId, $idTournee, $statut]);

        return (int) $stmt->fetchColumn();
    }

    private function derniereFinSurPlace(string $idTournee): ?string
    {
        $stmt = $this->pdo->prepare('SELECT MAX(fin_sur_place) FROM arrets WHERE entreprise_id = ? AND tournee_id = ?');
        $stmt->execute([$this->entrepriseId, $idTournee]);
        $valeur = $stmt->fetchColumn();

        return $valeur === false || $valeur === null ? null : (string) $valeur;
    }
}