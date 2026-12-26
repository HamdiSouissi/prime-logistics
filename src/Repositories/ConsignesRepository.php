<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

/**
 * V1.7.0.2 — Mouvements de consignes. Le solde d'un client est la somme
 * « livré − repris + correction » par contenant ; il ne dépend d'aucune tournée.
 */
final class ConsignesRepository extends Repository
{
    public const JOURS_RELANCE = 30;
    public const PAR_PAGE = 30;

    public static function tablePresente(\PDO $pdo): bool
    {
        static $presente = null;
        if ($presente === null) {
            $st = $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'consignes_mouvements'");
            $presente = (int) $st->fetchColumn() === 1;
        }

        return $presente;
    }

    /** @return list<string> contenants qui ont au moins un mouvement */
    public function codesUtilises(): array
    {
        return array_map('strval', array_column($this->fetchAll(
            'SELECT DISTINCT article_code FROM consignes_mouvements WHERE entreprise_id = ?',
            [$this->entreprise()]
        ), 'article_code'));
    }

    /**
     * Mouvements d'une livraison verrouillée. Une ligne à 0 et 0 n'est pas écrite ;
     * un second envoi ne crée rien (clé livraison + contenant).
     *
     * @param array<string, array{livre: int, repris: int}> $lignes
     * @param array<string, string> $libelles par code
     */
    public function ecrireLivraison(string $livraisonId, ?string $lieuId, ?string $tourneeNom, ?string $auteurNom, string $faitLe, array $lignes, array $libelles): void
    {
        foreach ($lignes as $code => $ligne) {
            if ($ligne['livre'] === 0 && $ligne['repris'] === 0) {
                continue;
            }
            $this->run(
                "INSERT IGNORE INTO consignes_mouvements
                    (id, entreprise_id, lieu_id, livraison_id, article_code, article_libelle, livre, repris, source, tournee_nom, auteur_nom, fait_le)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'livraison', ?, ?, ?)",
                [
                    self::uuid(), $this->entreprise(), $lieuId, $livraisonId, (string) $code,
                    mb_substr((string) ($libelles[$code] ?? $code), 0, 40), $ligne['livre'], $ligne['repris'],
                    $tourneeNom === null ? null : mb_substr($tourneeNom, 0, 120),
                    $auteurNom === null ? null : mb_substr($auteurNom, 0, 120),
                    $faitLe,
                ]
            );
        }
    }

    /**
     * Soldes non nuls ou non, par client et par contenant.
     *
     * @param list<string>|null $lieuIds null = tous les clients
     * @return list<array{lieu_id: string, code: string, libelle: string, solde: int, derniere_reprise: ?string, premier: string}>
     */
    public function soldes(?array $lieuIds = null): array
    {
        if ($lieuIds === []) {
            return [];
        }
        $filtre = $lieuIds === null ? '' : ' AND lieu_id IN (' . implode(', ', array_fill(0, count($lieuIds), '?')) . ')';
        $rows = $this->fetchAll(
            "SELECT lieu_id, article_code, MAX(article_libelle) AS libelle,
                    SUM(CAST(livre AS SIGNED) - CAST(repris AS SIGNED) + correction) AS solde,
                    MAX(CASE WHEN repris > 0 THEN fait_le END) AS derniere_reprise,
                    MIN(fait_le) AS premier
             FROM consignes_mouvements
             WHERE entreprise_id = ? AND lieu_id IS NOT NULL$filtre
             GROUP BY lieu_id, article_code
             ORDER BY article_code",
            [$this->entreprise(), ...($lieuIds ?? [])]
        );

        return array_map(static fn (array $r): array => [
            'lieu_id' => (string) $r['lieu_id'],
            'code' => (string) $r['article_code'],
            'libelle' => (string) $r['libelle'],
            'solde' => (int) $r['solde'],
            'derniere_reprise' => $r['derniere_reprise'] !== null ? (string) $r['derniere_reprise'] : null,
            'premier' => (string) $r['premier'],
        ], $rows);
    }

    /** @return array<string, int> solde par contenant après les mouvements faits jusqu'à cette heure */
    public function soldesAu(string $lieuId, string $jusqua): array
    {
        $rows = $this->fetchAll(
            'SELECT article_code, SUM(CAST(livre AS SIGNED) - CAST(repris AS SIGNED) + correction) AS solde
             FROM consignes_mouvements
             WHERE entreprise_id = ? AND lieu_id = ? AND fait_le <= ?
             GROUP BY article_code',
            [$this->entreprise(), $lieuId, $jusqua]
        );

        return array_map('intval', array_column($rows, 'solde', 'article_code'));
    }

    /**
     * Une page de mouvements, du plus récent au plus ancien ; les contenants d'une même
     * livraison sont réunis.
     *
     * @return array{mouvements: list<array<string, mixed>>, suite: ?string}
     */
    public function mouvements(string $lieuId, ?string $avant): array
    {
        $params = [$this->entreprise(), $lieuId];
        $borne = '';
        if ($avant !== null) {
            $borne = ' AND fait_le < ?';
            $params[] = $avant;
        }
        $groupes = $this->fetchAll(
            "SELECT fait_le, source, tournee_nom, auteur_nom FROM consignes_mouvements
             WHERE entreprise_id = ? AND lieu_id = ?$borne
             GROUP BY fait_le, source, tournee_nom, auteur_nom
             ORDER BY fait_le DESC LIMIT " . (self::PAR_PAGE + 1),
            $params
        );
        $suite = count($groupes) > self::PAR_PAGE;
        $groupes = array_slice($groupes, 0, self::PAR_PAGE);
        if ($groupes === []) {
            return ['mouvements' => [], 'suite' => null];
        }
        $plusAncien = (string) $groupes[count($groupes) - 1]['fait_le'];
        $lignes = $this->fetchAll(
            "SELECT fait_le, source, tournee_nom, auteur_nom, article_code, article_libelle, livre, repris, correction, note
             FROM consignes_mouvements
             WHERE entreprise_id = ? AND lieu_id = ? AND fait_le >= ?$borne
             ORDER BY fait_le DESC, article_code",
            [$this->entreprise(), $lieuId, $plusAncien, ...($avant !== null ? [$avant] : [])]
        );
        $parCle = [];
        foreach ($lignes as $l) {
            $cle = implode('|', [$l['fait_le'], $l['source'], $l['tournee_nom'], $l['auteur_nom']]);
            $parCle[$cle] ??= [
                'fait_le' => (string) $l['fait_le'],
                'source' => (string) $l['source'],
                'tournee_nom' => $l['tournee_nom'],
                'auteur_nom' => $l['auteur_nom'],
                'lignes' => [],
            ];
            $parCle[$cle]['lignes'][] = [
                'code' => (string) $l['article_code'],
                'libelle' => (string) $l['article_libelle'],
                'livre' => (int) $l['livre'],
                'repris' => (int) $l['repris'],
                'correction' => (int) $l['correction'],
                'note' => $l['note'],
            ];
        }

        return ['mouvements' => array_values($parCle), 'suite' => $suite ? $plusAncien : null];
    }

    /**
     * Ramène le solde d'un contenant à la valeur comptée, par une ligne de correction.
     * Le client est verrouillé pendant le calcul.
     *
     * @return int|null écart écrit (0 = rien à corriger), null si le client n'existe pas
     */
    public function corriger(string $lieuId, string $code, string $libelle, int $solde, string $note, ?string $auteurNom, string $faitLe): ?int
    {
        return self::enTransaction($this->pdo, function () use ($lieuId, $code, $libelle, $solde, $note, $auteurNom, $faitLe): ?int {
            if ($this->fetchOne('SELECT id FROM lieux WHERE entreprise_id = ? AND id = ? FOR UPDATE', [$this->entreprise(), $lieuId]) === null) {
                return null;
            }
            $actuel = $this->fetchOne(
                'SELECT COALESCE(SUM(CAST(livre AS SIGNED) - CAST(repris AS SIGNED) + correction), 0) AS solde
                 FROM consignes_mouvements WHERE entreprise_id = ? AND lieu_id = ? AND article_code = ?',
                [$this->entreprise(), $lieuId, $code]
            );
            $ecart = $solde - (int) ($actuel['solde'] ?? 0);
            if ($ecart !== 0) {
                $this->run(
                    "INSERT INTO consignes_mouvements
                        (id, entreprise_id, lieu_id, article_code, article_libelle, correction, source, note, auteur_nom, fait_le)
                     VALUES (?, ?, ?, ?, ?, ?, 'correction', ?, ?, ?)",
                    [self::uuid(), $this->entreprise(), $lieuId, $code, mb_substr($libelle, 0, 40), max(-32000, min(32000, $ecart)), $note, $auteurNom, $faitLe]
                );
            }

            return $ecart;
        });
    }
}
