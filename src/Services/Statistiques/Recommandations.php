<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

use PrimeLogistics\Services\AiServiceFactory;
use PrimeLogistics\Services\Livraison\ConfigurationLivraison;
use PrimeLogistics\Support\FileCache;

/**
 * Recommandations : constats calculés par des règles sur les agrégats (jamais inventés). L'IA ne fait que
 * reformuler ces constats (voir RecommandationsIa) ; sans IA, le texte de la règle est affiché tel quel.
 * Moins de 4 semaines d'historique : aucune recommandation, message d'attente.
 */
final class Recommandations extends Base
{
    private const HISTORIQUE_MIN_JOURS = 28;
    private const IGNORE_JOURS = 30;
    private const PERIMES_SEUIL_PCT = 8.0;
    private const ECHECS_SEUIL = 2;

    /** @return array<string, mixed> */
    public function calculer(Filtres $f, string $utilisateurId, bool $ia = false): array
    {
        $premier = $this->ligne("SELECT MIN(date) AS d FROM tournees WHERE entreprise_id = ? AND statut = 'terminee'", [$f->entrepriseId])['d'] ?? null;
        $jours = $premier !== null ? (int) (new \DateTimeImmutable('today'))->diff(new \DateTimeImmutable((string) $premier))->days : 0;
        if ($premier === null || $jours < self::HISTORIQUE_MIN_JOURS) {
            return ['assez_historique' => false, 'historique_jours' => $jours, 'recommandations' => []];
        }

        // V1.7.0.1 : pas de constat sur les périmés pour une activité qui n'en a pas.
        $activite = $this->ligne('SELECT activite FROM entreprises WHERE id = ?', [$f->entrepriseId])['activite'] ?? null;
        $perimes = !empty(ConfigurationLivraison::definition($activite)['modules']['perimes']) ? $this->produitsPerimes($f) : [];
        $items = array_merge($this->journeeLongue($f), $this->echecsMagasin($f), $perimes, $this->chargementLong($f));
        $ignorees = array_column($this->lignes(
            'SELECT cle FROM stats_recos_ignorees WHERE entreprise_id = ? AND utilisateur_id = ? AND ignore_jusqu_au > NOW()',
            [$f->entrepriseId, $utilisateurId]
        ), 'cle');
        usort($items, static fn (array $a, array $b): int => $b['poids'] <=> $a['poids']);
        // Le texte de l'IA est partagé par toute l'entreprise : l'empreinte porte sur les constats AVANT
        // le retrait des recommandations ignorées par cette personne, qui ne sont filtrées qu'ensuite.
        $items = $this->reformuler($items, $f, $ia);
        $items = array_slice(array_values(array_filter($items, static fn (array $r): bool => !in_array($r['cle'], $ignorees, true))), 0, 6);

        return ['assez_historique' => true, 'historique_jours' => $jours, 'recommandations' => $items];
    }

    /**
     * Texte rédigé par l'IA, gardé en base par entreprise et filtres (empreinte des constats). Sans demande
     * explicite ($ia), on lit seulement le cache ; sans IA ou en cas d'échec, le texte de la règle reste.
     *
     * @param list<array<string, mixed>> $items
     * @return list<array<string, mixed>>
     */
    private function reformuler(array $items, Filtres $f, bool $ia): array
    {
        if ($items === []) {
            return $items;
        }
        $constats = array_map(static fn (array $r): array => [
            'cle' => (string) $r['cle'], 'titre' => (string) $r['titre'], 'constat' => (string) $r['constat'], 'gain' => (string) $r['gain'],
        ], array_slice($items, 0, 8));
        $empreinte = sha1((string) json_encode($constats, JSON_UNESCAPED_UNICODE));
        $cle = substr($f->cle(), 0, 160);

        $ligne = $this->ligne('SELECT empreinte, contenu FROM stats_recos_cache WHERE entreprise_id = ? AND cle_filtre = ?', [$f->entrepriseId, $cle]);
        $textes = null;
        if (($ligne['empreinte'] ?? null) === $empreinte) {
            $decode = json_decode((string) $ligne['contenu'], true);
            $textes = is_array($decode) ? $decode : null;
        } elseif ($ia) {
            // Après un échec de l'IA : 10 minutes sans la rappeler (clé entreprise + filtre).
            $echecs = new FileCache(__DIR__ . '/../../../storage/cache/reco-ia-echec');
            $cleEchec = 'reco-echec:' . $f->entrepriseId . ':' . $cle;
            if ($echecs->get($cleEchec) === null) {
                try {
                    $textes = AiServiceFactory::create(__DIR__ . '/../../../storage/logs')->redigerStatistiques($constats);
                } catch (\Throwable) {
                    $textes = null;
                }
                if ($textes === null) {
                    $echecs->set($cleEchec, true, 600);
                }
            }
            if ($textes !== null) {
                $stmt = $this->pdo->prepare(
                    'INSERT INTO stats_recos_cache (entreprise_id, cle_filtre, empreinte, contenu) VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE empreinte = VALUES(empreinte), contenu = VALUES(contenu), genere_le = NOW()'
                );
                $stmt->execute([$f->entrepriseId, $cle, $empreinte, json_encode($textes, JSON_UNESCAPED_UNICODE)]);
            }
        }

        foreach ($items as &$r) {
            $t = $textes[(string) $r['cle']] ?? null;
            $r['texte_ia'] = is_array($t);
            if (is_array($t)) {
                $r['titre'] = (string) $t['titre'];
                $r['constat'] = (string) $t['constat'];
            }
        }
        unset($r);

        return $items;
    }

    public function ignorer(string $entrepriseId, string $utilisateurId, string $cle): void
    {
        $stmt = $this->pdo->prepare(
            'INSERT INTO stats_recos_ignorees (entreprise_id, utilisateur_id, cle, ignore_jusqu_au)
             VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ' . self::IGNORE_JOURS . ' DAY))
             ON DUPLICATE KEY UPDATE ignore_jusqu_au = VALUES(ignore_jusqu_au)'
        );
        $stmt->execute([$entrepriseId, $utilisateurId, substr($cle, 0, 80)]);
    }

    /** @return list<array<string, mixed>> */
    private function journeeLongue(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $out = [];
        foreach ($this->lignes(
            "SELECT t.tournee_type_id AS id, MAX(t.tournee_type_nom) AS nom, COUNT(*) AS passages,
                    SUM(TIMESTAMPDIFF(MINUTE, t.depart_reel, t.fin_reelle) > ?) AS longues,
                    AVG(TIMESTAMPDIFF(MINUTE, t.depart_reel, t.fin_reelle)) AS moyenne
             FROM tournees t WHERE $w AND t.tournee_type_id IS NOT NULL AND t.depart_reel IS NOT NULL AND t.fin_reelle > t.depart_reel
             GROUP BY t.tournee_type_id HAVING passages >= 3 AND longues * 2 >= passages",
            [Filtres::JOURNEE_MAX_MIN, ...$p]
        ) as $r) {
            $exces = max(1, (int) round((float) $r['moyenne']) - Filtres::JOURNEE_MAX_MIN);
            $out[] = [
                'cle' => 'journee:' . $r['id'], 'type' => 'journee', 'poids' => 100 + $exces,
                'titre' => $r['nom'] . ' dépasse 8 h ' . (int) $r['longues'] . ((int) $r['longues'] > 1 ? ' jours sur ' : ' jour sur ') . (int) $r['passages'],
                'constat' => 'Durée moyenne de ' . (int) round((float) $r['moyenne']) . ' min, soit ' . $exces . ' min de plus que 8 h.',
                'gain' => 'Gain estimé : ' . $exces . ' min par jour',
                'action' => ['libelle' => 'Rééquilibrer', 'ecran' => 'repartition'],
                'faits' => ['tournee' => $r['nom'], 'jours_depassement' => (int) $r['longues'], 'passages' => (int) $r['passages'], 'duree_moyenne_min' => (int) round((float) $r['moyenne'])],
            ];
        }

        return $out;
    }

    /** @return list<array<string, mixed>> */
    private function echecsMagasin(Filtres $f): array
    {
        [$w, $p] = $f->where();
        $mois = max(1.0, $f->jours() / 30);
        $out = [];
        foreach ($this->lignes(
            "SELECT a.lieu_id AS id, MAX(COALESCE(a.lieu_nom, l.nom)) AS nom, MAX(l.numero) AS numero,
                    COALESCE(NULLIF(TRIM(a.motif_echec), ''), 'Non précisé') AS motif, COUNT(*) AS n,
                    MIN(HOUR(a.arrivee_reelle)) AS heure_min
             FROM arrets a JOIN tournees t ON t.id = a.tournee_id LEFT JOIN lieux l ON l.id = a.lieu_id
             WHERE $w AND a.statut = 'echec' AND a.lieu_id IS NOT NULL GROUP BY a.lieu_id, motif HAVING n >= ?
             ORDER BY n DESC LIMIT 3",
            [...$p, self::ECHECS_SEUIL]
        ) as $r) {
            $nom = trim(($r['numero'] ? $r['numero'] . ' ' : '') . $r['nom']);
            $out[] = [
                'cle' => 'echecs:' . $r['id'] . ':' . md5((string) $r['motif']), 'type' => 'echecs', 'poids' => 60 + (int) $r['n'],
                'titre' => $nom . ' : ' . (int) $r['n'] . ' échecs « ' . $r['motif'] . ' »',
                'constat' => 'Ces échecs reviennent sur la période : le créneau ou l\'accès du point est à revoir.',
                'gain' => 'Gain estimé : environ ' . max(1, (int) round((int) $r['n'] / $mois)) . ' échecs par mois',
                'action' => ['libelle' => 'Voir le point', 'ecran' => 'points', 'lieu_id' => (string) $r['id']],
                'faits' => ['point' => $nom, 'motif' => (string) $r['motif'], 'echecs' => (int) $r['n']],
            ];
        }

        return $out;
    }

    /** @return list<array<string, mixed>> */
    private function produitsPerimes(Filtres $f): array
    {
        $mois = max(1.0, $f->jours() / 30);
        $out = [];
        foreach ((new Produits($this->pdo))->calculer($f)['produits'] as $x) {
            if ($x['taux_pct'] !== null && $x['taux_pct'] >= self::PERIMES_SEUIL_PCT && $x['perimes'] >= 5) {
                $out[] = [
                    'cle' => 'produit:' . md5((string) $x['id']), 'type' => 'produit', 'poids' => 40 + (int) $x['taux_pct'],
                    'titre' => 'Baisser la préparation : ' . $x['nom'],
                    'constat' => str_replace('.', ',', (string) $x['taux_pct']) . ' % des unités préparées finissent périmées sur la période.',
                    'gain' => 'Gain estimé : environ ' . (int) round($x['perimes'] / $mois) . ' produits par mois',
                    'action' => ['libelle' => 'Voir le produit', 'ecran' => 'produits'],
                    'faits' => ['produit' => $x['nom'], 'taux_perimes_pct' => $x['taux_pct'], 'perimes' => $x['perimes']],
                ];
            }
        }

        return array_slice($out, 0, 3);
    }

    /** @return list<array<string, mixed>> */
    private function chargementLong(Filtres $f): array
    {
        $out = [];
        foreach ((new Tournees($this->pdo))->calculer($f)['tournees'] as $t) {
            if ($t['chargement_min'] !== null && $t['chargement_min'] > Filtres::CHARGEMENT_PREVU_MIN + 5) {
                $ecart = $t['chargement_min'] - Filtres::CHARGEMENT_PREVU_MIN;
                $out[] = [
                    'cle' => 'chargement:' . $t['id'], 'type' => 'chargement', 'poids' => 20 + $ecart,
                    'titre' => 'Avancer le chargement : ' . $t['nom'],
                    'constat' => 'Le chargement dure ' . $t['chargement_min'] . ' min au lieu des ' . Filtres::CHARGEMENT_PREVU_MIN . ' prévues.',
                    'gain' => 'Gain estimé : ' . $ecart . ' min par jour',
                    'action' => ['libelle' => 'Voir la tournée', 'ecran' => 'tournees'],
                    'faits' => ['tournee' => $t['nom'], 'chargement_min' => $t['chargement_min'], 'prevu_min' => Filtres::CHARGEMENT_PREVU_MIN],
                ];
            }
        }

        return $out;
    }
}
