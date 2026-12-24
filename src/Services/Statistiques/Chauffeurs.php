<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

/** Section « Chauffeurs » : tableau par chauffeur, livraisons par heure travaillée, étapes complètes. */
final class Chauffeurs extends Base
{
    /** @return array<string, mixed> */
    public function calculer(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $base = [];
        foreach ($this->lignes(
            "SELECT t.chauffeur_id AS id, MAX(u.nom) AS nom, COUNT(*) AS tournees,
                    AVG(TIME_TO_SEC(TIME(t.depart_reel))) AS depart, SUM(COALESCE(t.distance_m, 0)) AS distance,
                    SUM(CASE WHEN t.depart_reel IS NOT NULL AND t.fin_reelle > t.depart_reel
                        THEN TIMESTAMPDIFF(SECOND, t.depart_reel, t.fin_reelle) - COALESCE(t.pauses_s, 0) ELSE 0 END) AS travaille_s
             FROM tournees t LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id
             WHERE $w AND t.chauffeur_id IS NOT NULL GROUP BY t.chauffeur_id ORDER BY nom ASC",
            $p
        ) as $r) {
            $base[(string) $r['id']] = $r;
        }

        $arrets = [];
        foreach ($this->lignes(
            "SELECT t.chauffeur_id AS id, SUM(a.statut = 'fait') AS faits, SUM(a.statut = 'echec') AS echecs,
                    SUM(a.statut = 'fait' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL) AS mesures,
                    SUM(a.statut = 'fait' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL
                        AND TIMESTAMPDIFF(MINUTE, a.arrivee_prevue, a.arrivee_reelle) <= ?) AS ok,
                    AVG(CASE WHEN a.statut = 'fait' AND a.duree_s > 0 THEN a.duree_s END) AS sur_place
             FROM arrets a JOIN tournees t ON t.id = a.tournee_id WHERE $w AND t.chauffeur_id IS NOT NULL GROUP BY t.chauffeur_id",
            [Filtres::TOLERANCE_MIN, ...$p]
        ) as $r) {
            $arrets[(string) $r['id']] = $r;
        }

        $ecartsBl = [];
        foreach ($this->lignes(
            "SELECT t.chauffeur_id AS id, COUNT(*) AS n
             FROM livraison_lignes ll JOIN livraisons l ON l.id = ll.livraison_id
             JOIN arrets a ON a.id = l.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE $w AND ll.type = 'bl' AND ll.qte_initiale IS NOT NULL AND ll.qte_finale <> ll.qte_initiale AND t.chauffeur_id IS NOT NULL GROUP BY t.chauffeur_id",
            $p
        ) as $r) {
            $ecartsBl[(string) $r['id']] = (int) $r['n'];
        }

        // Étape « complète » : livraison verrouillée avec au moins une photo ET une signature.
        $completes = [];
        foreach ($this->lignes(
            "SELECT t.chauffeur_id AS id, COUNT(*) AS total,
                    SUM(EXISTS (SELECT 1 FROM medias m WHERE m.livraison_id = l.id AND m.type = 'photo')
                        AND EXISTS (SELECT 1 FROM medias m2 WHERE m2.livraison_id = l.id AND m2.type = 'signature')) AS completes
             FROM livraisons l JOIN arrets a ON a.id = l.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE $w AND l.statut = 'verrouillee' AND t.chauffeur_id IS NOT NULL GROUP BY t.chauffeur_id",
            $p
        ) as $r) {
            $completes[(string) $r['id']] = $this->pct($r['completes'], $r['total'], 0);
        }

        $lignes = [];
        foreach ($base as $id => $r) {
            $a = $arrets[$id] ?? [];
            $heures = (float) $r['travaille_s'] / 3600;
            $faits = (int) ($a['faits'] ?? 0);
            $lignes[] = [
                'id' => $id,
                'nom' => trim((string) ($r['nom'] ?? '')) !== '' ? (string) $r['nom'] : 'Chauffeur supprimé',
                'tournees' => (int) $r['tournees'],
                'livraisons' => $faits,
                'a_l_heure_pct' => $this->pct($a['ok'] ?? 0, $a['mesures'] ?? 0, 0),
                'sur_place_min' => $this->minutes($a['sur_place'] ?? null),
                'depart_moyen' => $this->heure($r['depart']),
                'km' => (int) round((float) $r['distance'] / 1000),
                'echecs' => (int) ($a['echecs'] ?? 0),
                'ecarts_bl' => $ecartsBl[$id] ?? 0,
                'livraisons_par_heure' => $heures > 0 && $faits > 0 ? round($faits / $heures, 1) : null,
                'etapes_completes_pct' => $completes[$id] ?? null,
            ];
        }

        return ['chauffeurs' => $lignes];
    }
}
