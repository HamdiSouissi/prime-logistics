<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

/**
 * Section « Produits et périmés ». « Livrés » = quantités préparées (les quantités livrées ne sont pas
 * enregistrées) ; manquants et refus = nombre de lignes de BL portant ce motif.
 */
final class Produits extends Base
{
    private const MOTIF_MANQUANT = 'Produit manquant';
    private const MOTIF_REFUS = 'Refus magasin';
    /** Taux de périmés (%) à partir duquel on conseille de réduire la préparation. */
    private const SEUIL_PERIMES_PCT = 5.0;
    /** Nombre de lignes « manquant » à partir duquel on conseille de sécuriser le stock. */
    private const SEUIL_MANQUANTS = 10;

    /** @return array<string, mixed> */
    public function calculer(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $produits = [];

        foreach ($this->lignes(
            "SELECT COALESCE(ll.produit_id, ll.code_barres, ll.libelle) AS cle, MAX(ll.libelle) AS libelle,
                    COALESCE(SUM(CASE WHEN ll.type = 'perime' THEN ll.qte_finale END), 0) AS perimes,
                    SUM(ll.type = 'bl' AND ll.motif = ?) AS manquants,
                    SUM(ll.type = 'bl' AND ll.motif = ?) AS refus
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE $w GROUP BY cle",
            [self::MOTIF_MANQUANT, self::MOTIF_REFUS, ...$p]
        ) as $r) {
            $produits[(string) $r['cle']] = [
                'nom' => (string) $r['libelle'], 'perimes' => (int) $r['perimes'],
                'manquants' => (int) $r['manquants'], 'refus' => (int) $r['refus'], 'livres' => 0,
            ];
        }

        foreach ($this->lignes(
            "SELECT COALESCE(pl.produit_id, pl.code_barres, pl.libelle) AS cle, MAX(pl.libelle) AS libelle, SUM(pl.quantite) AS n
             FROM preparation_lignes pl JOIN preparations pr ON pr.id = pl.preparation_id
             JOIN tournees t ON t.entreprise_id = pr.entreprise_id
                AND (t.id = pr.tournee_id OR (pr.tournee_id IS NULL AND t.affectation_id = pr.affectation_id))
             WHERE $w GROUP BY cle",
            $p
        ) as $r) {
            $cle = (string) $r['cle'];
            $produits[$cle] ??= ['nom' => (string) $r['libelle'], 'perimes' => 0, 'manquants' => 0, 'refus' => 0, 'livres' => 0];
            $produits[$cle]['livres'] = (int) $r['n'];
        }

        $lignes = [];
        foreach ($produits as $id => $x) {
            $taux = $this->pct($x['perimes'], $x['livres']);
            $lignes[] = [
                'id' => $id,
                'nom' => $x['nom'],
                'livres' => $x['livres'] > 0 ? $x['livres'] : null,
                'perimes' => $x['perimes'],
                'taux_pct' => $taux,
                'manquants' => $x['manquants'],
                'refus' => $x['refus'],
                'conseil' => $this->conseil($taux, $x['manquants']),
            ];
        }
        usort($lignes, static fn (array $a, array $b): int => [$b['perimes'], $b['manquants']] <=> [$a['perimes'], $a['manquants']]);

        return [
            'produits' => array_slice($lignes, 0, 60),
            'motifs_bl' => $this->motifsBl($f),
            'perimes_semaines' => $this->perimesParSemaine($f),
            'livres_est_prepare' => true,
        ];
    }

    private function conseil(?float $taux, int $manquants): ?string
    {
        if ($taux !== null && $taux >= self::SEUIL_PERIMES_PCT) {
            return 'Réduire de ' . (int) round($taux) . ' %';
        }
        if ($manquants >= self::SEUIL_MANQUANTS) {
            return 'Sécuriser le stock';
        }

        return $taux !== null ? 'Stable' : null;
    }

    /** @return array{total: int, motifs: list<array{motif: string, nombre: int}>} */
    private function motifsBl(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $motifs = array_map(static fn (array $r): array => ['motif' => (string) $r['motif_lib'], 'nombre' => (int) $r['n']], $this->lignes(
            "SELECT COALESCE(NULLIF(TRIM(ll.motif), ''), 'Non précisé') AS motif_lib, COUNT(*) AS n
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE $w AND ll.type = 'bl' GROUP BY motif_lib ORDER BY n DESC LIMIT 8",
            $p
        ));

        return ['total' => array_sum(array_column($motifs, 'nombre')), 'motifs' => $motifs];
    }

    /** @return list<array{semaine: string, numero: int, perimes: int}> */
    private function perimesParSemaine(Filtres $f): array
    {
        [$w, $p] = $f->where();

        return array_map(static fn (array $r): array => [
            'semaine' => (string) $r['lundi'], 'numero' => (int) $r['numero'], 'perimes' => (int) $r['n'],
        ], $this->lignes(
            "SELECT DATE_SUB(t.date, INTERVAL WEEKDAY(t.date) DAY) AS lundi, WEEK(t.date, 3) AS numero, COALESCE(SUM(ll.qte_finale), 0) AS n
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE $w AND ll.type = 'perime' GROUP BY lundi, numero ORDER BY lundi ASC",
            $p
        ));
    }
}
