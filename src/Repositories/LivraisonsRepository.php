<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Services\Livraison\Activites;
use PrimeLogistics\Services\Livraison\Protocoles;

/**
 * Dépôt des protocoles et livraisons (V1.4).
 */
final class LivraisonsRepository extends Repository
{
    /**
     * Verrou commun à toute écriture de protocoles : l'entreprise d'abord, les protocoles ensuite.
     * À appeler dans une transaction, avant toute autre lecture.
     */
    public function verrouillerEntreprise(): void
    {
        $this->fetchOne('SELECT id FROM entreprises WHERE id = ? FOR UPDATE', [$this->entreprise()]);
    }

    /** @return array<string, array<string, mixed>> Indexés par code ; `$verrou` = lecture verrouillante. */
    public function protocolesActifs(bool $verrou = false): array
    {
        $rows = $this->fetchAll(
            'SELECT id, code, nom, version, definition
             FROM protocoles
             WHERE entreprise_id = ? AND actif = 1' . ($verrou ? ' FOR UPDATE' : ''),
            [$this->entreprise()]
        );
        $parCode = [];
        foreach ($rows as $row) {
            $parCode[(string) $row['code']] = [
                'id' => (string) $row['id'],
                'code' => (string) $row['code'],
                'nom' => (string) $row['nom'],
                'version' => (int) $row['version'],
                'definition' => json_decode((string) $row['definition'], true) ?: [],
            ];
        }

        return $parCode;
    }

    /** @return array<string, string> type_point => protocole_code */
    public function rattachementsTypesPoints(): array
    {
        $rows = $this->fetchAll(
            'SELECT type_point, protocole_code
             FROM protocoles_types_points
             WHERE entreprise_id = ?',
            [$this->entreprise()]
        );
        $map = [];
        foreach ($rows as $row) {
            $map[(string) $row['type_point']] = (string) $row['protocole_code'];
        }

        return $map;
    }

    public function trouverProtocoleParId(string $id): ?array
    {
        $row = $this->fetchOne(
            'SELECT id, code, nom, version, definition, actif
             FROM protocoles
             WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
        if ($row === null) {
            return null;
        }
        $row['version'] = (int) $row['version'];
        $row['actif'] = (int) $row['actif'];
        $row['definition'] = json_decode((string) $row['definition'], true) ?: [];

        return $row;
    }

    /**
     * Crée les protocoles d'une activité qui manquent à l'entreprise et fait suivre ceux dont
     * le modèle a changé depuis (nouvelle version ; les choix « obligatoire » sont gardés).
     */
    public function initialiserProtocoles(string $activite): void
    {
        // Les protocoles « Personnalisé » ne sont créés et modifiés que par la publication.
        $codes = array_values(array_filter(
            Activites::codesProtocoles($activite),
            static fn (string $code): bool => !\PrimeLogistics\Services\Livraison\Definitions\Personnalise::estCodeProtocole($code)
        ));
        if ($codes === []) {
            return;
        }
        // Cas courant : tout existe et tout est à jour, donc aucune transaction ni écriture.
        if (!$this->protocolesAReprendre($codes)) {
            return;
        }
        self::enTransaction($this->pdo, function () use ($codes): void {
            $this->verrouillerEntreprise();
            foreach ($codes as $code) {
                $dernier = $this->dernierProtocole($code, true);
                $def = Protocoles::defaut($code);
                $empreinte = Protocoles::empreinte($def);
                if ($dernier === null) {
                    $this->run(
                        'INSERT IGNORE INTO protocoles (id, entreprise_id, code, nom, version, definition, actif, modele_empreinte)
                         VALUES (?, ?, ?, ?, 1, ?, 1, ?)',
                        [
                            self::uuid(),
                            $this->entreprise(),
                            $code,
                            (string) $def['nom'],
                            json_encode($def, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                            $empreinte,
                        ]
                    );
                    continue;
                }
                if ($dernier['modele_empreinte'] === $empreinte) {
                    continue;
                }
                $actuelle = json_decode((string) $dernier['definition'], true) ?: [];
                $personnalise = (int) $dernier['personnalise'] === 1;
                if ($personnalise) {
                    $def = Protocoles::reporterObligatoires($def, $actuelle);
                }
                if (Protocoles::empreinte($def) === Protocoles::empreinte($actuelle)) {
                    $this->run('UPDATE protocoles SET modele_empreinte = ? WHERE id = ?', [$empreinte, $dernier['id']]);
                    continue;
                }
                $this->creerNouvelleVersion($code, (int) $dernier['version'] + 1, $def, $personnalise);
            }
        });
    }

    /** Dernière version d'un protocole ; `$verrou` = lecture verrouillante, donc jamais périmée. */
    private function dernierProtocole(string $code, bool $verrou = false): ?array
    {
        return $this->fetchOne(
            'SELECT id, version, definition, personnalise, modele_empreinte FROM protocoles
             WHERE entreprise_id = ? AND code = ? ORDER BY version DESC LIMIT 1' . ($verrou ? ' FOR UPDATE' : ''),
            [$this->entreprise(), $code]
        );
    }

    /**
     * Un protocole manque-t-il, ou son modèle a-t-il changé ? Simple lecture.
     *
     * @param list<string> $codes
     */
    private function protocolesAReprendre(array $codes): bool
    {
        foreach ($codes as $code) {
            if (\PrimeLogistics\Services\Livraison\Definitions\Personnalise::estCodeProtocole($code)) {
                continue;
            }
            $dernier = $this->dernierProtocole($code);
            if ($dernier === null || $dernier['modele_empreinte'] !== Protocoles::empreinte(Protocoles::defaut($code))) {
                return true;
            }
        }

        return false;
    }

    /** Protocoles « Produits frais » et leurs rattachements, sans toucher à ceux qui existent. */
    public function initialiserProtocolesDefaut(): void
    {
        self::enTransaction($this->pdo, function (): void {
            $this->initialiserProtocoles(Activites::DEFAUT);
            $this->run(
                "INSERT IGNORE INTO protocoles_types_points (entreprise_id, type_point, protocole_code)
                 VALUES (?, 'magasin', 'produits_frais_magasin'), (?, 'boutique', 'depose_boutique')",
                [$this->entreprise(), $this->entreprise()]
            );
        });
    }

    /** Rattache les deux types de points aux protocoles de l'activité. */
    public function rattacherTypesPoints(string $activite): void
    {
        $protocoles = Activites::pourEntreprise($this->pdo, $this->entreprise(), $activite)['protocoles'];
        foreach (['magasin', 'boutique'] as $type) {
            $this->run(
                'INSERT INTO protocoles_types_points (entreprise_id, type_point, protocole_code)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE protocole_code = VALUES(protocole_code)',
                [$this->entreprise(), $type, $protocoles[$type]]
            );
        }
    }

    /** Crée une nouvelle version active d'un protocole et désactive les versions précédentes. */
    public function creerNouvelleVersion(string $code, int $version, array $definition, bool $personnalise = false): string
    {
        $id = self::uuid();
        $empreinte = \PrimeLogistics\Services\Livraison\Definitions\Personnalise::estCodeProtocole($code)
            ? null
            : Protocoles::empreinte(Protocoles::defaut($code));
        self::enTransaction($this->pdo, function () use ($id, $code, $version, $definition, $personnalise, $empreinte): void {
            $this->run(
                'UPDATE protocoles SET actif = 0 WHERE entreprise_id = ? AND code = ? AND actif = 1',
                [$this->entreprise(), $code]
            );
            $this->run(
                'INSERT INTO protocoles (id, entreprise_id, code, nom, version, definition, actif, personnalise, modele_empreinte)
                 VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
                [
                    $id,
                    $this->entreprise(),
                    $code,
                    (string) ($definition['nom'] ?? $code),
                    $version,
                    json_encode($definition, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                    $personnalise ? 1 : 0,
                    $empreinte,
                ]
            );
        });

        return $id;
    }

    public function trouverParId(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM livraisons WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    public function trouverParArret(string $arretId): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM livraisons WHERE entreprise_id = ? AND arret_id = ?',
            [$this->entreprise(), $arretId]
        );
    }

    /** @return list<array<string, mixed>> */
    public function reponsesDe(string $livraisonId): array
    {
        return $this->fetchAll(
            'SELECT etape, action, valeur, maj_le
             FROM livraison_reponses
             WHERE livraison_id = ?',
            [$livraisonId]
        );
    }

    /** @return list<array<string, mixed>> */
    public function lignesDe(string $livraisonId): array
    {
        return $this->fetchAll(
            'SELECT id, type, produit_id, code_barres, libelle, qte_initiale, qte_finale, motif, note, source, position
             FROM livraison_lignes
             WHERE livraison_id = ?
             ORDER BY type, position',
            [$livraisonId]
        );
    }

    /**
     * Enregistre l'instantané complet d'une livraison en transaction.
     *
     * @param array<string, mixed> $livraison
     * @param array<string, array<string, mixed>> $reponses
     * @param list<array<string, mixed>> $lignes
     */
    public function enregistrerInstantane(array $livraison, array $reponses, array $lignes): void
    {
        self::enTransaction($this->pdo, function () use ($livraison, $reponses, $lignes): void {
            $id = (string) $livraison['id'];
            $existante = $this->trouverParId($id);
            $etapesJson = json_encode(array_values($livraison['etapes_validees']), JSON_UNESCAPED_UNICODE);

            if ($existante === null) {
                $this->run(
                    'INSERT INTO livraisons
                        (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le, responsable_nom)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [
                        $id,
                        $this->entreprise(),
                        $livraison['arret_id'],
                        $livraison['protocole_id'],
                        $livraison['protocole_version'],
                        $livraison['statut'],
                        $livraison['etape_courante'],
                        $etapesJson,
                        $livraison['ouverte_le'],
                        $livraison['responsable_nom'],
                    ]
                );
            } else {
                // Verrou atomique : une livraison signée entre-temps ne peut plus être modifiée.
                $maj = $this->run(
                    "UPDATE livraisons
                     SET statut = ?, etape_courante = ?, etapes_validees = ?, responsable_nom = ?
                     WHERE entreprise_id = ? AND id = ? AND statut <> 'verrouillee'",
                    [
                        $livraison['statut'],
                        $livraison['etape_courante'],
                        $etapesJson,
                        $livraison['responsable_nom'],
                        $this->entreprise(),
                        $id,
                    ]
                );
                // rowCount() = 0 peut aussi signifier « valeurs identiques » : on relit le statut.
                if ($maj->rowCount() === 0 && (string) ($this->trouverParId($id)['statut'] ?? '') === 'verrouillee') {
                    throw new ElementVerrouilleException('Livraison verrouillée.');
                }
            }

            $this->run('DELETE FROM livraison_reponses WHERE livraison_id = ?', [$id]);
            foreach ($reponses as $etape => $actions) {
                if (!is_array($actions)) {
                    continue;
                }
                foreach ($actions as $action => $valeur) {
                    $this->run(
                        'INSERT INTO livraison_reponses (livraison_id, etape, action, valeur)
                         VALUES (?, ?, ?, ?)',
                        [
                            $id,
                            (string) $etape,
                            (string) $action,
                            json_encode($valeur, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                        ]
                    );
                }
            }

            $this->run('DELETE FROM livraison_lignes WHERE livraison_id = ?', [$id]);
            foreach ($lignes as $ligne) {
                $this->run(
                    'INSERT INTO livraison_lignes
                        (id, livraison_id, type, produit_id, code_barres, libelle, qte_initiale, qte_finale, motif, note, source, position)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [
                        $ligne['id'],
                        $id,
                        $ligne['type'],
                        $ligne['produit_id'],
                        $ligne['code_barres'],
                        $ligne['libelle'],
                        $ligne['qte_initiale'],
                        $ligne['qte_finale'],
                        $ligne['motif'],
                        $ligne['note'],
                        $ligne['source'],
                        $ligne['position'],
                    ]
                );
            }
        });
    }

    /** @param list<string> $etapesValidees */
    public function verrouiller(string $id, string $verrouilleLe, array $etapesValidees): void
    {
        $this->run(
            "UPDATE livraisons
             SET statut = 'verrouillee', verrouille_le = ?, etapes_validees = ?
             WHERE entreprise_id = ? AND id = ?",
            [
                $verrouilleLe,
                json_encode(array_values($etapesValidees), JSON_UNESCAPED_UNICODE),
                $this->entreprise(),
                $id,
            ]
        );
    }

    /**
     * V1.7.0.2 — Écarts de bon de livraison et alertes de température d'une journée,
     * en deux requêtes groupées pour tous les arrêts.
     *
     * @param list<string> $arretIds
     * @return array<string, array{ecarts: list<array<string, mixed>>, alertes_temperature: list<array<string, mixed>>}>
     */
    public function ecartsEtAlertes(array $arretIds): array
    {
        if ($arretIds === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($arretIds), '?'));
        $params = [$this->entreprise(), ...$arretIds];
        $parArret = [];
        foreach ($this->fetchAll(
            "SELECT l.arret_id, g.libelle, g.qte_initiale, g.qte_finale, g.motif
             FROM livraisons l JOIN livraison_lignes g ON g.livraison_id = l.id
             WHERE l.entreprise_id = ? AND l.arret_id IN ($marques)
               AND g.type = 'bl' AND g.qte_initiale IS NOT NULL AND g.qte_finale <> g.qte_initiale",
            $params
        ) as $r) {
            $parArret[(string) $r['arret_id']]['ecarts'][] = [
                'libelle' => (string) $r['libelle'],
                'prevue' => (int) $r['qte_initiale'],
                'finale' => (int) $r['qte_finale'],
                'motif' => $r['motif'],
            ];
        }
        $definitions = [];
        foreach ($this->fetchAll(
            "SELECT l.arret_id, l.protocole_id, p.definition, r.etape, r.action, r.valeur
             FROM livraisons l
             JOIN livraison_reponses r ON r.livraison_id = l.id
             JOIN protocoles p ON p.id = l.protocole_id AND p.entreprise_id = l.entreprise_id
             WHERE l.entreprise_id = ? AND l.arret_id IN ($marques) AND r.valeur LIKE '%\"valeur\"%'",
            $params
        ) as $r) {
            $pid = (string) $r['protocole_id'];
            if (!isset($definitions[$pid])) {
                $definitions[$pid] = [];
                foreach (json_decode((string) $r['definition'], true)['etapes'] ?? [] as $etape) {
                    foreach ($etape['actions'] ?? [] as $action) {
                        if (($action['bloc'] ?? '') === 'mesure') {
                            $definitions[$pid][$etape['code'] . ':' . $action['code']] = $action;
                        }
                    }
                }
            }
            $action = $definitions[$pid][$r['etape'] . ':' . $r['action']] ?? null;
            $reponse = json_decode((string) $r['valeur'], true);
            if ($action === null || !is_numeric($reponse['valeur'] ?? null) || (float) $reponse['valeur'] <= (float) $action['seuil_max']) {
                continue;
            }
            $parArret[(string) $r['arret_id']]['alertes_temperature'][] = [
                'libelle' => (string) $action['libelle'],
                'valeur' => (float) $reponse['valeur'],
                'decision' => $reponse['decision'] ?? null,
            ];
        }

        return array_map(static fn (array $a): array => $a + ['ecarts' => [], 'alertes_temperature' => []], $parArret);
    }

    /**
     * État synthétique des livraisons pour une liste d'arrêts (live.today).
     *
     * @param list<string> $arretIds
     * @return array<string, array{statut: string, etape_courante: string, medias_declares: int, medias_recus: int, dernier_recu: ?string}>
     */
    public function statutsParArrets(array $arretIds): array
    {
        if ($arretIds === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($arretIds), '?'));
        $rows = $this->fetchAll(
            "SELECT l.arret_id, l.statut, l.etape_courante,
                    COUNT(m.id) AS medias_declares,
                    COALESCE(SUM(m.recu_le IS NOT NULL), 0) AS medias_recus,
                    MAX(m.recu_le) AS dernier_recu
             FROM livraisons l
             LEFT JOIN medias m ON m.livraison_id = l.id AND m.entreprise_id = l.entreprise_id
             WHERE l.entreprise_id = ? AND l.arret_id IN ($marques)
             GROUP BY l.arret_id, l.statut, l.etape_courante",
            [$this->entreprise(), ...$arretIds]
        );
        $parArret = [];
        foreach ($rows as $row) {
            $parArret[(string) $row['arret_id']] = [
                'statut' => (string) $row['statut'],
                'etape_courante' => (string) $row['etape_courante'],
                'medias_declares' => (int) $row['medias_declares'],
                'medias_recus' => (int) $row['medias_recus'],
                'dernier_recu' => $row['dernier_recu'] !== null ? (string) $row['dernier_recu'] : null,
            ];
        }

        return $parArret;
    }
}
