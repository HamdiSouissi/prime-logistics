<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

use PrimeLogistics\Services\EcartTournee;

/** Section « Tournées » : un tableau par tournée type, km par tournée et chargement au dépôt. */
final class Tournees extends Base
{
    /** @return array<string, mixed> */
    public function calculer(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $base = [];
        foreach ($this->lignes(
            "SELECT t.tournee_type_id AS id, MAX(t.tournee_type_nom) AS nom, COUNT(*) AS passages,
                    AVG((SELECT COUNT(*) FROM arrets a0 WHERE a0.tournee_id = t.id)) AS points,
                    AVG(CASE WHEN t.depart_reel IS NOT NULL AND t.fin_reelle > t.depart_reel
                        THEN TIMESTAMPDIFF(SECOND, t.depart_reel, t.fin_reelle) - COALESCE(t.pauses_s, 0) END) AS duree,
                    AVG(t.conduite_s) AS conduite, AVG(t.sur_place_s) AS sur_place, AVG(NULLIF(t.distance_m, 0)) AS distance
             FROM tournees t WHERE $w AND t.tournee_type_id IS NOT NULL
             GROUP BY t.tournee_type_id ORDER BY nom ASC",
            $p
        ) as $r) {
            $base[(string) $r['id']] = $r;
        }

        $ponctualite = [];
        foreach ($this->lignes(
            "SELECT t.tournee_type_id AS id,
                    SUM(a.statut = 'fait' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL) AS mesures,
                    SUM(a.statut = 'fait' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL
                        AND TIMESTAMPDIFF(MINUTE, a.arrivee_prevue, a.arrivee_reelle) <= ?) AS ok
             FROM arrets a JOIN tournees t ON t.id = a.tournee_id WHERE $w AND t.tournee_type_id IS NOT NULL GROUP BY t.tournee_type_id",
            [Filtres::TOLERANCE_MIN, ...$p]
        ) as $r) {
            $ponctualite[(string) $r['id']] = $this->pct($r['ok'], $r['mesures'], 0);
        }

        $ecarts = [];
        foreach ($this->lignes(
            "SELECT t.tournee_type_id AS id, t.depart_reel, t.fin_reelle, t.fin_prevue, t.duree_prevue_s, t.pauses_s
             FROM tournees t WHERE $w AND t.tournee_type_id IS NOT NULL",
            $p
        ) as $t) {
            $e = EcartTournee::minutes($t, (int) ($t['pauses_s'] ?? 0));
            if ($e !== null) {
                $ecarts[(string) $t['id']][] = $e;
            }
        }

        $chargement = [];
        foreach ($this->lignes(
            "SELECT t.tournee_type_id AS id, AVG(TIMESTAMPDIFF(SECOND, c.debut, c.fin)) AS s
             FROM chargements c JOIN tournees t ON t.id = c.tournee_id
             WHERE $w AND c.fin IS NOT NULL AND t.tournee_type_id IS NOT NULL GROUP BY t.tournee_type_id",
            $p
        ) as $r) {
            $chargement[(string) $r['id']] = $this->minutes($r['s']);
        }

        $lignes = [];
        foreach ($base as $id => $r) {
            $lignes[] = [
                'id' => $id,
                'nom' => (string) $r['nom'],
                'passages' => (int) $r['passages'],
                'points' => $r['points'] !== null ? (int) round((float) $r['points']) : null,
                'duree_min' => $this->minutes($r['duree']),
                'conduite_min' => $this->minutes($r['conduite']),
                'sur_place_min' => $this->minutes($r['sur_place']),
                'km' => $r['distance'] !== null ? (int) round((float) $r['distance'] / 1000) : null,
                'a_l_heure_pct' => $ponctualite[$id] ?? null,
                'ecart_fin_min' => isset($ecarts[$id]) ? (int) round(array_sum($ecarts[$id]) / count($ecarts[$id])) : null,
                'chargement_min' => $chargement[$id] ?? null,
            ];
        }

        return ['tournees' => $lignes, 'chargement_prevu_min' => Filtres::CHARGEMENT_PREVU_MIN];
    }
}
