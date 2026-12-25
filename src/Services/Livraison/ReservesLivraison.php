<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

use PrimeLogistics\Repositories\SignalementsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Services\Livraison\Blocs\Reserves;
use PrimeLogistics\Support\Logger;

/**
 * V1.7.0.4 — Réserves d'une livraison : créées au verrouillage, dans sa transaction, à partir de
 * la réponse du bloc « reserves ». Une preuve n'est jamais refusée : le douteux est journalisé.
 */
final class ReservesLivraison
{
    /**
     * @param array<string, mixed> $definition protocole de la livraison
     * @param array<string, array<string, array<mixed>>> $reponses par étape puis action
     * @return list<array<string, mixed>> les lignes créées (un second envoi ne crée rien)
     */
    public static function creer(
        \PDO $pdo,
        string $entrepriseId,
        string $livraisonId,
        string $arretId,
        string $chauffeurId,
        string $chauffeurNom,
        ?string $signataire,
        string $signeLe,
        array $definition,
        array $reponses
    ): array {
        $liste = [];
        foreach ($definition['etapes'] ?? [] as $etape) {
            foreach ($etape['actions'] ?? [] as $action) {
                if (($action['bloc'] ?? '') === 'reserves' && MoteurProtocole::actionApplicable($action, $reponses)) {
                    $liste = [...$liste, ...Reserves::liste($reponses[(string) ($etape['code'] ?? '')][(string) ($action['code'] ?? '')] ?? [])];
                }
            }
        }
        if ($liste === [] || !SignalementsRepository::reservesPretes($pdo)) {
            return [];
        }

        $st = $pdo->prepare(
            'SELECT a.tournee_id, a.lieu_id, a.position, COALESCE(l.nom, a.lieu_nom) AS lieu_nom, ' . TourneesRepository::SQL_NOM . ' AS tournee_nom
             FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
             LEFT JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.id = ?'
        );
        $st->execute([$entrepriseId, $arretId]);
        $arret = $st->fetch(\PDO::FETCH_ASSOC) ?: [];

        $repo = SignalementsRepository::pourTournee($pdo, $entrepriseId, true);
        $journal = new Logger(dirname(__DIR__, 3) . '/storage/logs');
        $creees = [];
        foreach ($liste as $r) {
            if ($repo->trouver($r['id']) !== null) {
                continue;
            }
            if ($repo->idPris($r['id'])) {
                $journal->log('warning', 'réserve : identifiant d’une autre entreprise', ['id' => $r['id']]);
                continue;
            }
            if (Reserves::vague($r['description'])) {
                $journal->log('info', 'réserve : description vague', ['id' => $r['id']]);
            }
            $instant = $r['le'] !== null ? strtotime($r['le']) : false;
            $ligne = [
                'id' => $r['id'], 'type' => 'reserve', 'moment' => 'livraison',
                'motif' => $r['libelle'] !== '' ? $r['libelle'] : 'Autre', 'note' => $r['description'],
                'bacs' => (string) json_encode($r['code'] !== '' ? [$r['code']] : [], JSON_UNESCAPED_UNICODE), 'media_id' => $r['media_id'],
                'releve_le' => date('Y-m-d H:i:s', $instant === false ? time() : $instant),
                'tournee_id' => $arret['tournee_id'] ?? null, 'arret_id' => $arretId, 'lieu_id' => $arret['lieu_id'] ?? null,
                'chauffeur_id' => $chauffeurId, 'livraison_id' => $livraisonId,
                'lieu_nom' => isset($arret['lieu_nom']) ? mb_substr((string) $arret['lieu_nom'], 0, 160) : null,
                'tournee_nom' => $arret['tournee_nom'] ?? 'Tournée libre', 'chauffeur_nom' => $chauffeurNom !== '' ? $chauffeurNom : null,
                'arret_position' => isset($arret['position']) ? (int) $arret['position'] : null,
            ];
            $repo->creer($ligne);
            $repo->ajouterSuivi($r['id'], 'signale', $chauffeurNom, null, $ligne['releve_le']);
            $repo->ajouterSuivi($r['id'], 'signe', $signataire, null, $signeLe);
            $creees[] = $ligne;
        }
        if ($creees !== []) {
            self::noterLettreExistante($pdo, $entrepriseId, $repo, $creees);
        }

        return $creees;
    }

    /** Une lettre de voiture valide existe déjà : les réserves y figurent désormais. */
    private static function noterLettreExistante(\PDO $pdo, string $entrepriseId, SignalementsRepository $repo, array $creees): void
    {
        $st = $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lettres_voiture'");
        if ((int) $st->fetchColumn() !== 1) {
            return;
        }
        $st = $pdo->prepare(
            "SELECT 1 FROM lettres_voiture v JOIN tournees t ON t.entreprise_id = v.entreprise_id AND (v.tournee_id = t.id OR v.affectation_id = t.affectation_id)
             WHERE v.entreprise_id = ? AND v.statut = 'valide' AND t.id = ? AND (v.type = 'tournee' OR v.lieu_id = ?) LIMIT 1"
        );
        $st->execute([$entrepriseId, $creees[0]['tournee_id'], $creees[0]['lieu_id']]);
        if ($st->fetchColumn() === false) {
            return;
        }
        foreach ($creees as $ligne) {
            $repo->noterLettre((string) $ligne['id']);
        }
    }
}
