<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

use PrimeLogistics\Services\Livraison\Activites;

/** Section « Magasins » : tableau par point de livraison, temps sur place et périmés par enseigne. */
final class Magasins extends Base
{
    private const ENSEIGNES = [
        'carrefour-city' => 'Carrefour City', 'franprix' => 'Franprix', 'monoprix' => 'Monoprix',
        'intermarche' => 'Intermarché', 'g20' => 'G20', 'auchan' => 'Auchan', 'autre' => 'Autre',
    ];

    /** @return array<string, mixed> */
    public function calculer(Filtres $f): array
    {
        [$w, $p] = $f->where();
        // Les chiffres d'un module ne comptent que les tournées (`tournees.activite`) d'une activité qui l'a ;
        // les tournées sans activité (avant 1.7.0.1) restent comptées.
        $perimesW = $w . self::avecModule('perimes');
        $produitsW = $w . self::avecModule('produits');
        $preparationW = $w . self::avecModule('preparation');
        $lignes = [];
        foreach ($this->lignes(
            "SELECT a.lieu_id AS id, MAX(l.numero) AS numero, MAX(COALESCE(a.lieu_nom, l.nom)) AS nom, MAX(l.enseigne) AS enseigne,
                    COUNT(DISTINCT a.id) AS passages, SUM(a.statut = 'echec') AS echecs,
                    AVG(CASE WHEN a.statut = 'fait' AND a.duree_s > 0 THEN a.duree_s END) AS sur_place,
                    AVG(CASE WHEN a.statut = 'fait' THEN TIME_TO_SEC(TIME(a.arrivee_reelle)) END) AS arrivee,
                    AVG(cc.nombre) AS cagettes
             FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id
             LEFT JOIN lieux l ON l.id = a.lieu_id
             LEFT JOIN chargement_cagettes cc ON cc.arret_id = a.id
             WHERE $w AND a.lieu_id IS NOT NULL AND a.statut IN ('fait', 'echec')
             GROUP BY a.lieu_id ORDER BY passages DESC, nom ASC LIMIT 200",
            $p
        ) as $r) {
            $lignes[(string) $r['id']] = $r;
        }

        $perimes = $this->parLieu(
            "SELECT a.lieu_id AS id, COALESCE(SUM(ll.qte_finale), 0) AS n
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE $perimesW AND ll.type = 'perime' AND a.lieu_id IS NOT NULL GROUP BY a.lieu_id",
            $p
        );
        $ecarts = $this->parLieu(
            "SELECT a.lieu_id AS id, COUNT(*) AS n
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE $produitsW AND ll.type = 'bl' AND ll.qte_initiale IS NOT NULL AND ll.qte_finale <> ll.qte_initiale AND a.lieu_id IS NOT NULL GROUP BY a.lieu_id",
            $p
        );
        [$sousRequete, $paramsPrepares] = $this->preparationsParTournee('pr.lieu_id AS id, pl.quantite AS q', $preparationW, $p);
        $prepares = $this->parLieu(
            "SELECT id, COALESCE(SUM(q), 0) AS n FROM $sousRequete GROUP BY id",
            $paramsPrepares
        );

        $out = [];
        $parEnseigne = [];
        foreach ($lignes as $id => $r) {
            $enseigne = $r['enseigne'] !== null ? (self::ENSEIGNES[(string) $r['enseigne']] ?? 'Autre') : null;
            $surPlace = $this->minutes($r['sur_place']);
            $tauxPerimes = $this->pct($perimes[$id] ?? 0, $prepares[$id] ?? 0);
            $out[] = [
                'id' => $id,
                'numero' => $r['numero'] !== null && $r['numero'] !== '' ? (string) $r['numero'] : null,
                'nom' => trim((string) ($r['nom'] ?? '')) !== '' ? (string) $r['nom'] : 'Point supprimé',
                'enseigne' => $enseigne,
                'passages' => (int) $r['passages'],
                'sur_place_min' => $surPlace,
                'arrivee_moyenne' => $this->heure($r['arrivee']),
                'cagettes' => $r['cagettes'] !== null ? round((float) $r['cagettes'], 1) : null,
                'perimes_pct' => $tauxPerimes,
                'ecarts_bl' => $ecarts[$id] ?? 0,
                'echecs' => (int) $r['echecs'],
            ];
            if ($enseigne !== null) {
                $e = &$parEnseigne[$enseigne];
                $e ??= ['sur_place' => [], 'perimes' => 0, 'prepares' => 0];
                if ($surPlace !== null) {
                    $e['sur_place'][] = $surPlace;
                }
                $e['perimes'] += $perimes[$id] ?? 0;
                $e['prepares'] += $prepares[$id] ?? 0;
                unset($e);
            }
        }

        $enseignes = [];
        foreach ($parEnseigne as $nom => $e) {
            $enseignes[] = [
                'enseigne' => $nom,
                'sur_place_min' => $e['sur_place'] !== [] ? (int) round(array_sum($e['sur_place']) / count($e['sur_place'])) : null,
                'perimes_pct' => $this->pct($e['perimes'], $e['prepares']),
            ];
        }

        return ['magasins' => $out, 'enseignes' => $enseignes];
    }

    /** Condition SQL (constantes du registre seulement) sur l'activité de la tournée. */
    private static function avecModule(string $module): string
    {
        $codes = array_column(array_filter(Activites::toutes(), static fn (array $a): bool => !empty($a['modules'][$module])), 'code');

        return " AND (t.activite IS NULL OR t.activite IN ('" . implode("','", $codes) . "'))";
    }

    /**
     * @param list<mixed> $params
     * @return array<string, int>
     */
    private function parLieu(string $sql, array $params): array
    {
        $out = [];
        foreach ($this->lignes($sql, $params) as $r) {
            $out[(string) $r['id']] = (int) $r['n'];
        }

        return $out;
    }
}
