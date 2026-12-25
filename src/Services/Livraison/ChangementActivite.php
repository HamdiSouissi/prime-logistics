<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * V1.7.0.1 — Changement d'activité : range les réglages de l'ancienne et reprend ceux de
 * la nouvelle. À appeler dans une transaction. Les points passent par des requêtes groupées.
 */
final class ChangementActivite
{
    /**
     * @param array<string, mixed> $entreprise ligne « entreprises » avant le changement
     */
    public static function appliquer(\PDO $pdo, array $entreprise, string $activite): void
    {
        $entrepriseId = (string) $entreprise['id'];
        $ancienneCode = (string) ($entreprise['activite'] ?? '');
        // Sans activité choisie, les valeurs en place sont rangées sous l'activité par défaut.
        $rangement = $ancienneCode !== '' ? $ancienneCode : Activites::DEFAUT;
        $ancienne = Activites::pourEntreprise($pdo, $entrepriseId, $rangement);
        $nouvelle = Activites::pourEntreprise($pdo, $entrepriseId, $activite);

        $pdo->prepare(
            'INSERT INTO activites_reglages (entreprise_id, activite, duree_magasin_min, duree_boutique_min, motifs_bl)
             SELECT id, ?, duree_magasin_min, duree_boutique_min, motifs_bl FROM entreprises WHERE id = ?
             ON DUPLICATE KEY UPDATE duree_magasin_min = VALUES(duree_magasin_min),
                 duree_boutique_min = VALUES(duree_boutique_min), motifs_bl = VALUES(motifs_bl)'
        )->execute([$rangement, $entrepriseId]);
        $pdo->prepare(
            'INSERT INTO lieux_types_activite (lieu_id, activite, entreprise_id, type)
             SELECT id, ?, entreprise_id, type FROM lieux WHERE entreprise_id = ?
             ON DUPLICATE KEY UPDATE type = VALUES(type)'
        )->execute([$rangement, $entrepriseId]);

        $st = $pdo->prepare('SELECT * FROM activites_reglages WHERE entreprise_id = ? AND activite = ?');
        $st->execute([$entrepriseId, $activite]);
        $reglage = $st->fetch(\PDO::FETCH_ASSOC) ?: null;
        // Premier choix d'une activité aux mêmes types de points : les réglages en place sont gardés.
        $adopte = $reglage === null && $ancienneCode === '' && self::memesTypes($ancienne, $nouvelle);

        if (!$adopte) {
            $pdo->prepare('UPDATE entreprises SET duree_magasin_min = ?, duree_boutique_min = ?, motifs_bl = ? WHERE id = ?')->execute([
                (int) ($reglage['duree_magasin_min'] ?? $nouvelle['types']['magasin']['duree']),
                (int) ($reglage['duree_boutique_min'] ?? $nouvelle['types']['boutique']['duree']),
                $reglage['motifs_bl'] ?? null,
                $entrepriseId,
            ]);
        }

        if (self::reclasse($pdo, $entrepriseId, $ancienne, $nouvelle)) {
            // Premier passage : tous les points prennent le type par défaut de l'activité.
            $pdo->prepare('UPDATE lieux SET type = ? WHERE entreprise_id = ?')->execute([$nouvelle['type_defaut'], $entrepriseId]);
        } elseif (self::dejaRangee($pdo, $entrepriseId, $activite)) {
            // Retour : chaque point retrouve son type ; un point créé depuis prend le type par défaut.
            $pdo->prepare(
                'UPDATE lieux l LEFT JOIN lieux_types_activite t ON t.lieu_id = l.id AND t.activite = ?
                 SET l.type = COALESCE(t.type, ?) WHERE l.entreprise_id = ?'
            )->execute([$activite, $nouvelle['type_defaut'], $entrepriseId]);
        }
    }

    /** Les points seront-ils reclassés au type par défaut en passant à cette activité ? */
    public static function reclasse(\PDO $pdo, string $entrepriseId, array $ancienne, array $nouvelle): bool
    {
        return !self::memesTypes($ancienne, $nouvelle) && !self::dejaRangee($pdo, $entrepriseId, (string) $nouvelle['code']);
    }

    private static function memesTypes(array $a, array $b): bool
    {
        return $a['types']['magasin']['nom'] === $b['types']['magasin']['nom']
            && $a['types']['boutique']['nom'] === $b['types']['boutique']['nom'];
    }

    private static function dejaRangee(\PDO $pdo, string $entrepriseId, string $activite): bool
    {
        $st = $pdo->prepare('SELECT 1 FROM lieux_types_activite WHERE entreprise_id = ? AND activite = ? LIMIT 1');
        $st->execute([$entrepriseId, $activite]);

        return $st->fetchColumn() !== false;
    }
}
