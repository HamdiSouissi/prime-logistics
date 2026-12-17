<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

use PrimeLogistics\Services\EcartTournee;

/**
 * Vue d'ensemble : 6 chiffres avec mini-courbe et évolution, ponctualité jour par jour, répartition de la
 * journée, retards par jour et par heure, échecs par motif. Rien n'est inventé : donnée absente = null.
 */
final class Apercu extends Base
{
    private const JOINTURE_PERIMES = 'FROM livraison_lignes ll
        JOIN livraisons l ON l.id = ll.livraison_id
        JOIN arrets a ON a.id = l.arret_id
        JOIN tournees t ON t.id = a.tournee_id';
    private const JOINTURE_PREPARES = 'FROM preparation_lignes pl
        JOIN preparations p ON p.id = pl.preparation_id
        JOIN tournees t ON t.entreprise_id = p.entreprise_id
            AND (t.id = p.tournee_id OR (p.tournee_id IS NULL AND t.affectation_id = p.affectation_id))';

    /** @return array<string, mixed> */
    public function calculer(Filtres $f): array
    {
        $courant = $this->mesures($f, false);
        $precedent = $this->mesures($f, true);
        $buckets = $this->buckets($f);

        $serie = static fn (callable $valeur): array => array_map($valeur, array_keys($buckets));
        $quot = fn (int|float $a, int|float $b): ?float => $b > 0 ? round($a / $b, 3) : null;

        $jour = $courant['jour'];
        $parBucket = [];
        foreach ($buckets as $cle => $dates) {
            $agg = ['faits' => 0, 'echecs' => 0, 'mesures' => 0, 'ok' => 0, 'km' => 0.0, 'ecarts' => [], 'per' => 0, 'prep' => 0];
            foreach ($dates as $d) {
                $j = $jour[$d] ?? null;
                if ($j === null) {
                    continue;
                }
                $agg['faits'] += $j['faits'];
                $agg['echecs'] += $j['echecs'];
                $agg['mesures'] += $j['mesures'];
                $agg['ok'] += $j['a_l_heure'];
                $agg['km'] += $j['distance_m'] / 1000;
                array_push($agg['ecarts'], ...$j['ecarts']);
                $agg['per'] += $j['perimes'];
                $agg['prep'] += $j['prepares'];
            }
            $parBucket[$cle] = $agg;
        }

        $pctSerie = fn (string $a, string $b): array => $serie(fn ($k) => $this->pct($parBucket[$k][$a], $parBucket[$k][$b]));
        $ponctualiteJour = [];
        foreach ($buckets as $cle => $dates) {
            $ponctualiteJour[] = ['date' => $cle, 'pct' => $this->pct($parBucket[$cle]['ok'], $parBucket[$cle]['mesures']), 'livraisons' => $parBucket[$cle]['faits']];
        }

        $pire = null;
        foreach ($ponctualiteJour as $p) {
            if ($p['pct'] !== null && $p['livraisons'] > 0 && ($pire === null || $p['pct'] < $pire['pct'])) {
                $pire = $p;
            }
        }

        $c = $courant;
        $p = $precedent;
        $kpis = [
            'livraisons' => $this->evolution((float) $c['faits'], (float) $p['faits'], '%', 1) + [
                'serie' => $serie(fn ($k) => (float) $parBucket[$k]['faits']),
            ],
            'a_l_heure' => $this->evolution($c['ponctualite'], $p['ponctualite'], 'pt', 1) + ['serie' => $pctSerie('ok', 'mesures')],
            'ecart_fin' => $this->evolution($c['ecart'], $p['ecart'], 'min', -1) + [
                'serie' => $serie(fn ($k) => $this->moy($parBucket[$k]['ecarts'])),
            ],
            'taux_echec' => $this->evolution($c['taux_echec'], $p['taux_echec'], 'pt', -1) + [
                'serie' => $serie(fn ($k) => $this->pct($parBucket[$k]['echecs'], $parBucket[$k]['faits'] + $parBucket[$k]['echecs'])),
            ],
            'perimes' => $this->evolution($c['perimes_pct'], $p['perimes_pct'], 'pt', -1) + ['serie' => $pctSerie('per', 'prep')],
            'km_par_livraison' => $this->evolution($c['km_par_livraison'], $p['km_par_livraison'], 'km', -1) + [
                'serie' => $serie(fn ($k) => $quot($parBucket[$k]['km'], $parBucket[$k]['faits'])),
            ],
        ];

        return [
            'periode' => $f->periode,
            'du' => $f->debut->format('Y-m-d'),
            'au' => $f->fin->format('Y-m-d'),
            'tournees' => $c['tournees'],
            'livraisons' => $c['faits'],
            'kpis' => $kpis,
            'ponctualite_jour' => ['objectif' => Filtres::OBJECTIF_PONCTUALITE, 'points' => $ponctualiteJour, 'pire' => $pire],
            'journee' => $this->journee($f),
            'retards' => $this->retards($f),
            'echecs_motifs' => $this->motifs($f),
        ];
    }

    /**
     * Dates de la période regroupées : un jour par entrée, ou une semaine (lundi) au-delà de 100 jours.
     *
     * @return array<string, list<string>>
     */
    private function buckets(Filtres $f): array
    {
        $out = [];
        for ($d = $f->debut; $d <= $f->fin; $d = $d->modify('+1 day')) {
            $iso = $d->format('Y-m-d');
            $cle = $f->jours() > 100 ? $d->modify('monday this week')->format('Y-m-d') : $iso;
            $out[$cle][] = $iso;
        }

        return $out;
    }

    /** @return array<string, mixed> */
    private function mesures(Filtres $f, bool $precedent): array
    {
        [$w, $p] = $f->where($precedent);
        $jour = [];
        $nouveau = static fn (): array => ['faits' => 0, 'echecs' => 0, 'mesures' => 0, 'a_l_heure' => 0, 'distance_m' => 0, 'ecarts' => [], 'perimes' => 0, 'prepares' => 0];

        foreach ($this->lignes(
            "SELECT t.date AS d,
                SUM(a.statut = 'fait') AS faits, SUM(a.statut = 'echec') AS echecs,
                SUM(a.statut = 'fait' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL) AS mesures,
                SUM(a.statut = 'fait' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL
                    AND TIMESTAMPDIFF(MINUTE, a.arrivee_prevue, a.arrivee_reelle) <= ?) AS a_l_heure
             FROM arrets a JOIN tournees t ON t.id = a.tournee_id WHERE $w GROUP BY t.date",
            [Filtres::TOLERANCE_MIN, ...$p]
        ) as $r) {
            $j = $jour[(string) $r['d']] ??= $nouveau();
            $j['faits'] = (int) $r['faits'];
            $j['echecs'] = (int) $r['echecs'];
            $j['mesures'] = (int) $r['mesures'];
            $j['a_l_heure'] = (int) $r['a_l_heure'];
            $jour[(string) $r['d']] = $j;
        }

        $ecarts = [];
        $distance = 0;
        $nbTournees = 0;
        foreach ($this->lignes(
            "SELECT t.date, t.depart_reel, t.fin_reelle, t.fin_prevue, t.duree_prevue_s, t.pauses_s, t.distance_m FROM tournees t WHERE $w",
            $p
        ) as $t) {
            $nbTournees++;
            $j = $jour[(string) $t['date']] ??= $nouveau();
            $j['distance_m'] += (int) ($t['distance_m'] ?? 0);
            $distance += (int) ($t['distance_m'] ?? 0);
            $e = EcartTournee::minutes($t, (int) ($t['pauses_s'] ?? 0));
            if ($e !== null) {
                $j['ecarts'][] = $e;
                $ecarts[] = $e;
            }
            $jour[(string) $t['date']] = $j;
        }

        foreach ($this->lignes(
            'SELECT t.date AS d, COALESCE(SUM(ll.qte_finale), 0) AS n ' . self::JOINTURE_PERIMES . " WHERE ll.type = 'perime' AND $w GROUP BY t.date",
            $p
        ) as $r) {
            $j = $jour[(string) $r['d']] ??= $nouveau();
            $j['perimes'] = (int) $r['n'];
            $jour[(string) $r['d']] = $j;
        }
        foreach ($this->lignes(
            'SELECT t.date AS d, COALESCE(SUM(pl.quantite), 0) AS n ' . self::JOINTURE_PREPARES . " WHERE $w GROUP BY t.date",
            $p
        ) as $r) {
            $j = $jour[(string) $r['d']] ??= $nouveau();
            $j['prepares'] = (int) $r['n'];
            $jour[(string) $r['d']] = $j;
        }

        $faits = array_sum(array_column($jour, 'faits'));
        $echecs = array_sum(array_column($jour, 'echecs'));
        $mesures = array_sum(array_column($jour, 'mesures'));

        return [
            'jour' => $jour,
            'tournees' => $nbTournees,
            'faits' => $faits,
            'ponctualite' => $this->pct(array_sum(array_column($jour, 'a_l_heure')), $mesures),
            'ecart' => $this->moy($ecarts),
            'taux_echec' => $this->pct($echecs, $faits + $echecs),
            'perimes_pct' => $this->pct(array_sum(array_column($jour, 'perimes')), array_sum(array_column($jour, 'prepares'))),
            'km_par_livraison' => $faits > 0 && $distance > 0 ? round($distance / 1000 / $faits, 1) : null,
        ];
    }

    /** @return array<string, mixed> */
    private function journee(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $r = $this->ligne(
            "SELECT AVG(t.sur_place_s) AS sur_place, AVG(t.conduite_s) AS conduite, AVG(t.pauses_s) AS pause,
                    (SELECT AVG(TIMESTAMPDIFF(SECOND, c.debut, c.fin)) FROM chargements c JOIN tournees t2 ON t2.id = c.tournee_id
                      WHERE c.fin IS NOT NULL AND t2.entreprise_id = ? AND t2.statut = 'terminee' AND t2.date BETWEEN ? AND ?) AS chargement
             FROM tournees t WHERE $w",
            [$f->entrepriseId, $f->debut->format('Y-m-d'), $f->fin->format('Y-m-d'), ...$p]
        );
        $parts = [
            'sur_place' => $this->minutes($r['sur_place'] ?? null),
            'conduite' => $this->minutes($r['conduite'] ?? null),
            'chargement' => $this->minutes($r['chargement'] ?? null),
            'pause' => $this->minutes($r['pause'] ?? null),
        ];
        $total = array_sum(array_filter($parts, static fn ($v): bool => $v !== null));
        $out = [];
        foreach ($parts as $cle => $min) {
            $out[$cle] = ['minutes' => $min, 'pct' => $min !== null && $total > 0 ? (int) round(100 * $min / $total) : null];
        }

        return ['moyenne_min' => $total > 0 ? $total : null, 'parts' => $out];
    }

    /**
     * Retards (arrivée > tolérance après l'heure prévue) par jour (lun=0) et par tranche de 2 h (6 h à 14 h et plus).
     *
     * @return array<string, mixed>
     */
    private function retards(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $cases = [];
        foreach ($this->lignes(
            "SELECT WEEKDAY(a.arrivee_reelle) AS jour, GREATEST(6, LEAST(14, FLOOR(HOUR(a.arrivee_reelle) / 2) * 2)) AS tranche,
                    COUNT(*) AS passages,
                    SUM(TIMESTAMPDIFF(MINUTE, a.arrivee_prevue, a.arrivee_reelle) > ?) AS retards
             FROM arrets a JOIN tournees t ON t.id = a.tournee_id
             WHERE $w AND a.statut = 'fait' AND a.arrivee_prevue IS NOT NULL AND a.arrivee_reelle IS NOT NULL
             GROUP BY jour, tranche",
            [Filtres::TOLERANCE_MIN, ...$p]
        ) as $r) {
            $cases[] = ['jour' => (int) $r['jour'], 'tranche' => (int) $r['tranche'], 'passages' => (int) $r['passages'], 'retards' => (int) $r['retards']];
        }
        $noir = null;
        foreach ($cases as $c) {
            if ($c['retards'] > 0 && ($noir === null || $c['retards'] > $noir['retards'])) {
                $noir = $c;
            }
        }

        return ['cases' => $cases, 'point_noir' => $noir];
    }

    /** @return array{total: int, motifs: list<array{motif: string, nombre: int}>} */
    private function motifs(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $motifs = array_map(static fn (array $r): array => ['motif' => (string) $r['motif'], 'nombre' => (int) $r['n']], $this->lignes(
            "SELECT COALESCE(NULLIF(TRIM(a.motif_echec), ''), 'Non précisé') AS motif, COUNT(*) AS n
             FROM arrets a JOIN tournees t ON t.id = a.tournee_id
             WHERE $w AND a.statut = 'echec' GROUP BY motif ORDER BY n DESC LIMIT 8",
            $p
        ));

        return ['total' => array_sum(array_column($motifs, 'nombre')), 'motifs' => $motifs];
    }
}
