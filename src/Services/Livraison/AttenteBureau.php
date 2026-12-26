<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Support\Logger;

/**
 * V1.7.0.4 — Attente à quai vue du bureau : le seuil, le quai et le début du déchargement de
 * chaque arrêt, et la notification envoyée une seule fois par arrêt.
 */
final class AttenteBureau
{
    /** Seuil d'alerte en minutes ; null si l'activité ne mesure pas l'attente. */
    public static function seuil(\PDO $pdo, string $entrepriseId): ?int
    {
        $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
        $definition = Activites::pourEntreprise($pdo, $entrepriseId, $entreprise['activite'] ?? null);
        // Seules les activités à réserves ont un bloc d'attente : aucune requête de plus ailleurs.
        if (empty($definition['modules']['reserves'])) {
            return null;
        }
        $actifs = (new LivraisonsRepository($pdo, $entrepriseId))->protocolesActifs();
        $seuils = [];
        foreach (['magasin', 'boutique'] as $type) {
            foreach ($actifs[(string) ($definition['protocoles'][$type] ?? '')]['definition']['etapes'] ?? [] as $etape) {
                foreach ($etape['actions'] ?? [] as $action) {
                    if (($action['bloc'] ?? '') === 'attente') {
                        $seuils[] = (int) ($action['alerte_min'] ?? 45);
                    }
                }
            }
        }

        return $seuils === [] ? null : min($seuils);
    }

    /**
     * Quai, début du déchargement et ouverture de la livraison, en une requête.
     *
     * @param list<string> $arretIds
     * @return array<string, array{quai: ?string, sans_quai: bool, debut: ?string, ouverte_le: ?string, statut: string}>
     */
    public static function etats(\PDO $pdo, string $entrepriseId, array $arretIds): array
    {
        if ($arretIds === []) {
            return [];
        }
        $st = $pdo->prepare(
            "SELECT l.arret_id, l.ouverte_le, l.statut, r.action, r.valeur
             FROM livraisons l
             LEFT JOIN livraison_reponses r ON r.livraison_id = l.id AND r.action IN ('attente', 'quai', 'acces')
             WHERE l.entreprise_id = ? AND l.arret_id IN (" . implode(', ', array_fill(0, count($arretIds), '?')) . ')'
        );
        $st->execute([$entrepriseId, ...$arretIds]);
        $etats = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $ligne) {
            $id = (string) $ligne['arret_id'];
            $etats[$id] ??= ['quai' => null, 'sans_quai' => false, 'debut' => null, 'ouverte_le' => $ligne['ouverte_le'], 'statut' => (string) $ligne['statut']];
            $valeur = json_decode((string) ($ligne['valeur'] ?? ''), true) ?: [];
            if ($ligne['action'] === 'acces') {
                $etats[$id]['sans_quai'] = ($valeur['valeur'] ?? null) === 'sans_quai';
            }
            if ($ligne['action'] === 'quai' && is_string($valeur['numero'] ?? null)) {
                $etats[$id]['quai'] = mb_substr(trim($valeur['numero']), 0, 10) ?: null;
            }
            if ($ligne['action'] === 'attente' && is_string($valeur['debut_le'] ?? null) && ($t = strtotime($valeur['debut_le'])) !== false) {
                $etats[$id]['debut'] = date('Y-m-d H:i:s', $t);
            }
        }

        return $etats;
    }

    /** Arrêt arrivé depuis plus que le seuil, sans déchargement : un seul envoi. Ne fait jamais échouer l'appel. */
    public static function verifier(\PDO $pdo, string $entrepriseId, string $auteurId): void
    {
        try {
            $seuil = self::seuil($pdo, $entrepriseId);
            if ($seuil === null) {
                return;
            }
            $st = $pdo->prepare(
                "SELECT a.id, a.arrivee_reelle, COALESCE(x.nom, a.lieu_nom) AS lieu_nom, u.nom AS chauffeur_nom
                 FROM arrets a
                 JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
                 LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = t.entreprise_id
                 LEFT JOIN lieux x ON x.id = a.lieu_id AND x.entreprise_id = a.entreprise_id
                 WHERE a.entreprise_id = ? AND t.date = ? AND t.statut = 'en_cours' AND a.statut = 'prevu' AND a.attente_prevenue_le IS NULL"
            );
            $st->execute([$entrepriseId, date('Y-m-d')]);
            $arrets = $st->fetchAll(\PDO::FETCH_ASSOC);
            $etats = self::etats($pdo, $entrepriseId, array_map(static fn (array $a): string => (string) $a['id'], $arrets));
            $limite = time() - $seuil * 60;
            foreach ($arrets as $arret) {
                $etat = $etats[(string) $arret['id']] ?? null;
                $arrive = $arret['arrivee_reelle'] ?? $etat['ouverte_le'] ?? null;
                if ($arrive === null || ($etat['debut'] ?? null) !== null || ($etat['statut'] ?? '') === 'verrouillee' || strtotime((string) $arrive) > $limite) {
                    continue;
                }
                $maj = $pdo->prepare('UPDATE arrets SET attente_prevenue_le = NOW() WHERE entreprise_id = ? AND id = ? AND attente_prevenue_le IS NULL');
                $maj->execute([$entrepriseId, $arret['id']]);
                if ($maj->rowCount() !== 1) {
                    continue;
                }
                AlerteBureau::envoyer(
                    $pdo,
                    $entrepriseId,
                    $auteurId,
                    (string) $arret['id'],
                    'Attente à quai · plus de ' . $seuil . ' min',
                    implode(' · ', array_filter([$arret['lieu_nom'], $arret['chauffeur_nom']])),
                    '/?ecran=endirect',
                    'attente-' . substr(str_replace('-', '', (string) $arret['id']), 0, 12)
                );
            }
        } catch (\Throwable $erreur) {
            (new Logger(dirname(__DIR__, 3) . '/storage/logs'))->log('warning', 'attente à quai : vérification impossible', ['erreur' => $erreur->getMessage()]);
        }
    }
}
