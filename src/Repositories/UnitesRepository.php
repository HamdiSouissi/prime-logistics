<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Services\Livraison\Activites;
use PrimeLogistics\Services\Livraison\CodeCollecte;
use PrimeLogistics\Services\Livraison\CodePalette;

/**
 * V1.7.0.1 — Unités scannées une à une (colis…). Une unité attendue appartient à
 * un point et à une date ; la tournée n'est posée qu'au chargement.
 */
final class UnitesRepository extends Repository
{
    public const STATUTS = ['attendu', 'charge', 'manquant', 'livre', 'refuse', 'avarie', 'retour', 'collecte'];
    private const STATUTS_DEPART = ['attendu', 'charge', 'manquant'];

    private const COLONNES = 'id, lieu_id, tournee_id, arret_id, demande_id, date, sens, nature, code, libelle, poids_g, statut, motif, note, source, statut_le, zone, surveille, scelle_depart, scelle_arrivee, rendu_le, depot_etat, depot_le, depot_note';
    private const DEPOT_ETATS = ['decharge', 'remis_tiers', 'introuvable'];
    private const SCELLES = ['intact', 'rompu', 'absent'];
    /** Motifs d'un refus décidé à l'arrivée : le seul statut final qu'une correction peut reprendre. */
    public const MOTIFS_SIGNALEMENT = ['Température hors plage', 'Scellé rompu ou absent'];

    public function trouver(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT ' . self::COLONNES . ' FROM unites WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    public function parCode(string $date, string $code): ?array
    {
        return $this->fetchOne(
            'SELECT ' . self::COLONNES . ' FROM unites WHERE entreprise_id = ? AND date = ? AND code = ?',
            [$this->entreprise(), $date, $code]
        );
    }

    /** Vrai si une unité de même code existe déjà à une date ultérieure (déjà replanifiée). */
    public function dejaReplanifiee(string $code, string $apresDate): bool
    {
        return $this->fetchOne(
            'SELECT 1 AS n FROM unites WHERE entreprise_id = ? AND code = ? AND date > ? LIMIT 1',
            [$this->entreprise(), $code, $apresDate]
        ) !== null;
    }

    /**
     * Crée une unité « attendu » (ou dans le statut donné pour un scan de terrain).
     *
     * @param array<string, mixed> $u
     */
    public function creer(array $u): string
    {
        $id = isset($u['id']) && !$this->idPris((string) $u['id']) ? (string) $u['id'] : self::uuid();
        $sens = ($u['sens'] ?? 'livraison') === 'collecte' ? 'collecte' : 'livraison';
        $this->run(
            'INSERT INTO unites (id, entreprise_id, lieu_id, tournee_id, arret_id, demande_id, date, sens, nature, code, libelle, poids_g, statut, motif, note, source, statut_le, zone, surveille, scelle_depart, scelle_arrivee)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $id, $this->entreprise(), $u['lieu_id'] ?? null, $u['tournee_id'] ?? null, $u['arret_id'] ?? null, $u['demande_id'] ?? null,
                $u['date'], $sens, $u['nature'] ?? 'colis', $u['code'], $u['libelle'] ?? null, $u['poids_g'] ?? null,
                $u['statut'] ?? 'attendu', $u['motif'] ?? null, $u['note'] ?? null, $u['source'] ?? 'saisie', $u['statut_le'] ?? null,
                $u['zone'] ?? null, empty($u['surveille']) ? 0 : 1, $u['scelle_depart'] ?? null, $u['scelle_arrivee'] ?? null,
            ]
        );

        return $id;
    }

    /** Correction d'une unité encore attendue (bureau). */
    public function corriger(string $id, string $lieuId, string $code, ?string $libelle, ?int $poidsG, ?string $zone = null, ?bool $surveille = null): void
    {
        $this->run(
            "UPDATE unites SET lieu_id = ?, code = ?, libelle = ?, poids_g = ?, zone = COALESCE(?, zone), surveille = COALESCE(?, surveille) WHERE entreprise_id = ? AND id = ? AND statut = 'attendu'",
            [$lieuId, $code, $libelle, $poidsG, $zone, $surveille === null ? null : (int) $surveille, $this->entreprise(), $id]
        );
    }

    /** Nature d'une unité créée pour cette tournée : celle de l'activité de la tournée. */
    public function natureDeTournee(string $tourneeId): string
    {
        $ligne = $this->fetchOne('SELECT activite FROM tournees WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $tourneeId]);
        $nature = (string) Activites::pourEntreprise($this->pdo, $this->entreprise(), $ligne['activite'] ?? null)['unite']['nature'];

        return in_array($nature, ['colis', 'bac', 'palette', 'contenant'], true) ? $nature : 'colis';
    }

    /** Sens des unités de la tournée (« collecte » ou « livraison »). */
    public function sensDeTournee(string $tourneeId): string
    {
        $ligne = $this->fetchOne('SELECT activite FROM tournees WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $tourneeId]);

        return Activites::sensPourEntreprise($this->pdo, $this->entreprise(), $ligne['activite'] ?? null);
    }

    /**
     * Bacs non remis rendus au dépôt en fin de tournée, retrouvés par identifiant ou par code.
     *
     * @param list<string> $ids
     * @param list<string> $codes
     */
    public function rendre(string $tourneeId, array $ids, array $codes = []): int
    {
        $criteres = [];
        foreach (['id' => $ids, 'code' => $codes] as $colonne => $valeurs) {
            if ($valeurs !== []) {
                $criteres[] = $colonne . ' IN (' . implode(', ', array_fill(0, count($valeurs), '?')) . ')';
            }
        }
        if ($criteres === []) {
            return 0;
        }

        return $this->run(
            "UPDATE unites SET rendu_le = NOW() WHERE entreprise_id = ? AND tournee_id = ? AND rendu_le IS NULL AND statut <> 'livre' AND sens <> 'collecte'
             AND (" . implode(' OR ', $criteres) . ')',
            [$this->entreprise(), $tourneeId, ...$ids, ...$codes]
        )->rowCount();
    }

    public function supprimerAttendue(string $id): bool
    {
        return $this->run(
            "DELETE FROM unites WHERE entreprise_id = ? AND id = ? AND statut = 'attendu'",
            [$this->entreprise(), $id]
        )->rowCount() === 1;
    }

    /** Prochain code libre « PL-AAMMJJ-0001 » pour une date. */
    public function codeSuivant(string $date): string
    {
        $prefixe = 'PL-' . date('ymd', (int) strtotime($date)) . '-';
        $ligne = $this->fetchOne(
            'SELECT MAX(CAST(SUBSTRING(code, ?) AS UNSIGNED)) AS n FROM unites WHERE entreprise_id = ? AND date = ? AND code LIKE ?',
            [strlen($prefixe) + 1, $this->entreprise(), $date, $prefixe . '%']
        );

        return $prefixe . str_pad((string) ((int) ($ligne['n'] ?? 0) + 1), 4, '0', STR_PAD_LEFT);
    }

    /** @return list<array<string, mixed>> unités d'un jour avec leur point et leur tournée */
    public function liste(string $date, ?string $statut = null, string $recherche = ''): array
    {
        return $this->lignesAvecPoint('u.date = ?', [$date], $statut, $recherche);
    }

    /**
     * Colis « retour », « manquant » ou jamais chargés (« attendu ») des jours passés, pas encore replanifiés.
     *
     * @return list<array<string, mixed>>
     */
    public function aReplanifier(string $avant): array
    {
        return $this->lignesAvecPoint(
            "u.date < ? AND u.statut IN ('retour', 'manquant', 'attendu')
             AND NOT EXISTS (SELECT 1 FROM unites s WHERE s.entreprise_id = u.entreprise_id AND s.code = u.code AND s.date > u.date)",
            [$avant]
        );
    }

    /**
     * @param list<mixed> $params
     * @return list<array<string, mixed>>
     */
    private function lignesAvecPoint(string $condition, array $params, ?string $statut = null, string $recherche = ''): array
    {
        $sqlCouleur = \PrimeLogistics\Support\CouleursTournees::colonnePresente($this->pdo) ? TourneesRepository::SQL_COULEUR : 'NULL';
        $sql = 'SELECT u.id, u.lieu_id, u.tournee_id, u.arret_id, u.demande_id, u.date, u.sens, u.nature, u.code, u.libelle, u.poids_g,
                       u.statut, u.motif, u.note, u.source, u.statut_le, u.zone, u.surveille, u.scelle_depart, u.scelle_arrivee, u.rendu_le,
                       u.depot_etat, u.depot_le, u.depot_note,
                       l.nom AS point_nom, l.adresse AS point_adresse, l.numero AS point_numero, l.type AS point_type,
                       l.lat AS point_lat, l.lng AS point_lng,
                       IF(t.id IS NULL, NULL, ' . TourneesRepository::SQL_NOM . ') AS tournee_nom,
                       IF(t.id IS NULL, NULL, ' . $sqlCouleur . ') AS tournee_couleur, us.nom AS chauffeur_nom
                FROM unites u
                LEFT JOIN lieux l ON l.id = u.lieu_id AND l.entreprise_id = u.entreprise_id
                LEFT JOIN tournees t ON t.id = u.tournee_id AND t.entreprise_id = u.entreprise_id
                LEFT JOIN utilisateurs us ON us.id = t.chauffeur_id AND us.entreprise_id = u.entreprise_id
                WHERE u.entreprise_id = ? AND ' . $condition;
        $valeurs = [$this->entreprise(), ...$params];
        if ($statut !== null) {
            $sql .= ' AND u.statut = ?';
            $valeurs[] = $statut;
        }
        if ($recherche !== '') {
            $motif = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $recherche) . '%';
            $sql .= ' AND (u.code LIKE ? OR l.nom LIKE ? OR l.adresse LIKE ?)';
            array_push($valeurs, $motif, $motif, $motif);
        }

        return $this->fetchAll($sql . ' ORDER BY u.date DESC, l.nom, u.code LIMIT 3000', $valeurs);
    }

    /**
     * Unités d'une date pour des points donnés, plus celles chargées dans la tournée.
     *
     * @param list<string> $lieuIds
     * @return list<array<string, mixed>>
     */
    public function pourTournee(string $date, array $lieuIds, ?string $tourneeId): array
    {
        if ($lieuIds === [] && $tourneeId === null) {
            return [];
        }
        $conditions = [];
        $valeurs = [$this->entreprise(), $date];
        if ($lieuIds !== []) {
            $conditions[] = 'lieu_id IN (' . implode(', ', array_fill(0, count($lieuIds), '?')) . ')';
            array_push($valeurs, ...$lieuIds);
        }
        if ($tourneeId !== null) {
            $conditions[] = 'tournee_id = ?';
            $valeurs[] = $tourneeId;
        }

        return $this->fetchAll(
            'SELECT ' . self::COLONNES . ' FROM unites WHERE entreprise_id = ? AND date = ? AND (' . implode(' OR ', $conditions) . ') ORDER BY code',
            $valeurs
        );
    }

    /**
     * Unités pointées à un arrêt (pour le moteur et la fiche).
     *
     * @return list<array<string, mixed>>
     */
    public function deArret(string $arretId): array
    {
        return $this->fetchAll(
            'SELECT ' . self::COLONNES . ' FROM unites WHERE entreprise_id = ? AND arret_id = ? ORDER BY code',
            [$this->entreprise(), $arretId]
        );
    }

    /**
     * Envoi du téléphone (chargement ou livraison). Jamais de rejet : une ligne
     * douteuse est ignorée et renvoyée pour le journal.
     *
     * @param list<mixed> $lignes
     * @param array<string, true> $lieuxAutorises lieux de la tournée (chargement) ou de l'arrêt (livraison)
     * @param list<string> $livreesIgnorees codes envoyés « livre » et non appliqués
     * @param list<string> $remisAilleurs codes remis à un autre point que le leur
     * @param bool $echecAnnulable livraison repassée « en cours » : ses colis « retour » peuvent revenir
     * @param list<string> $zonesEcartees codes dont la zone du téléphone diffère de celle enregistrée
     * @return list<string> raisons des lignes ignorées
     */
    public function appliquerTerrain(
        array $lignes,
        string $date,
        string $tourneeId,
        ?string $arretId,
        ?string $lieuArret,
        array $lieuxAutorises,
        array &$livreesIgnorees = [],
        array &$remisAilleurs = [],
        bool $echecAnnulable = false,
        array &$zonesEcartees = []
    ): array {
        $chargement = $arretId === null;
        $ignorees = [];
        $nature = $this->natureDeTournee($tourneeId);
        $estCollecte = $this->sensDeTournee($tourneeId) === 'collecte';
        foreach (array_slice($lignes, 0, 1500) as $brute) {
            if (!is_array($brute)) {
                $ignorees[] = 'ligne illisible';
                continue;
            }
            $code = is_string($brute['code'] ?? null) ? mb_substr(trim((string) preg_replace('/[\x00-\x1F\x7F]+/', '', $brute['code'])), 0, 64) : '';
            $code = $estCollecte ? mb_substr(CodeCollecte::normaliser($code), 0, 64) : mb_substr(CodePalette::normaliser($code, $nature), 0, 64);
            $statut = is_string($brute['statut'] ?? null) ? $brute['statut'] : '';
            $id = is_string($brute['id'] ?? null) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $brute['id']) === 1
                ? strtolower($brute['id']) : null;
            if ($code === '' || !in_array($statut, self::STATUTS, true)
                || ($statut === 'collecte' && (!$estCollecte || $chargement))
                || ($chargement && !in_array($statut, self::STATUTS_DEPART, true))) {
                $ignorees[] = 'donnée invalide : ' . $code;
                if (($statut === 'livre' || ($estCollecte && $statut === 'collecte')) && $code !== '') {
                    $livreesIgnorees[] = $code;
                }
                continue;
            }
            $motif = is_string($brute['motif'] ?? null) && trim($brute['motif']) !== '' ? mb_substr(trim($brute['motif']), 0, 60) : null;
            $note = is_string($brute['note'] ?? null) && trim($brute['note']) !== '' ? mb_substr(trim($brute['note']), 0, 200) : null;
            $libelle = is_string($brute['libelle'] ?? null) && trim($brute['libelle']) !== '' ? mb_substr(trim($brute['libelle']), 0, 160) : null;
            $poidsG = is_numeric($brute['poids_g'] ?? null) && (int) $brute['poids_g'] >= 0 ? min(100000000, (int) $brute['poids_g']) : null;
            $instant = is_string($brute['statut_le'] ?? null) ? strtotime($brute['statut_le']) : false;
            $statutLe = $instant === false ? date('Y-m-d H:i:s') : date('Y-m-d H:i:s', $instant);

            // Zone, bac surveillé et scellés : une valeur douteuse est simplement ignorée.
            $zone = is_string($brute['zone'] ?? null) && preg_match('/^[a-z0-9_]{1,40}$/', $brute['zone']) === 1 ? $brute['zone'] : null;
            $surveille = isset($brute['surveille']) ? !empty($brute['surveille']) : null;
            $scelleDepart = in_array($brute['scelle_depart'] ?? null, self::SCELLES, true) ? (string) $brute['scelle_depart'] : null;
            $scelleArrivee = !$chargement && in_array($brute['scelle_arrivee'] ?? null, self::SCELLES, true) ? (string) $brute['scelle_arrivee'] : null;

            try {
                $existante = $id !== null ? $this->trouver($id) : null;
                if ($estCollecte && $existante !== null) {
                    // En collecte, une unité retrouvée par son identifiant garde le code du serveur.
                    $code = (string) $existante['code'];
                } elseif ($existante === null || (string) $existante['code'] !== $code) {
                    $parCode = $this->parCode($date, $code);
                    if ($estCollecte && !$chargement && $parCode !== null && $id !== null && (string) $parCode['id'] !== $id
                        && (($parCode['arret_id'] !== null && (string) $parCode['arret_id'] !== $arretId)
                            || ($parCode['lieu_id'] !== null && (string) $parCode['lieu_id'] !== $lieuArret))) {
                        // Deux téléphones hors ligne ont tiré le même code EN- sur deux arrêts différents.
                        $nouveauCode = $code;
                        for ($n = 2; $this->parCode($date, $nouveauCode) !== null; $n++) {
                            $nouveauCode = mb_substr($code, 0, 58) . '-' . $n;
                        }
                        $ignorees[] = 'code en double renommé : ' . $code . ' → ' . $nouveauCode;
                        $code = $nouveauCode;
                        $existante = null;
                    } else {
                        $existante = $parCode;
                    }
                }
                if ($existante === null) {
                    if ($lieuArret === null) {
                        $ignorees[] = 'colis inconnu sans point : ' . $code;
                        if ($statut === 'livre' || ($estCollecte && $statut === 'collecte')) {
                            $livreesIgnorees[] = $code;
                        }
                        continue;
                    }
                    $this->creer([
                        'id' => $id, 'lieu_id' => $lieuArret, 'tournee_id' => $tourneeId, 'arret_id' => $arretId,
                        'date' => $date, 'sens' => $estCollecte ? 'collecte' : 'livraison', 'code' => $code,
                        'libelle' => $libelle, 'poids_g' => $poidsG, 'statut' => $statut, 'motif' => $motif, 'note' => $note,
                        'source' => 'scan', 'statut_le' => $statutLe, 'nature' => $nature, 'zone' => $zone,
                        'surveille' => $surveille, 'scelle_depart' => $scelleDepart, 'scelle_arrivee' => $scelleArrivee,
                    ]);
                    continue;
                }
                $lieu = $existante['lieu_id'] !== null ? (string) $existante['lieu_id'] : null;
                $autrePoint = $lieu !== null && !isset($lieuxAutorises[$lieu]);
                // En livraison, un colis d'un autre point du même jour est accepté (remis à un autre point).
                $statutFait = $estCollecte ? 'collecte' : 'livre';
                $dejaRemisAilleurs = !$chargement && (string) $existante['statut'] === $statutFait
                    && $existante['arret_id'] !== null && (string) $existante['arret_id'] !== $arretId;
                if ((string) $existante['date'] !== $date || ($chargement && $autrePoint) || $dejaRemisAilleurs) {
                    $ignorees[] = 'colis d’un autre point ou d’un autre jour : ' . $code;
                    if ($statut === $statutFait) {
                        $livreesIgnorees[] = $code;
                    }
                    continue;
                }
                $depart = in_array((string) $existante['statut'], self::STATUTS_DEPART, true);
                // Échec replanifié le même jour : le colis « retour » d'une autre tournée se recharge.
                $recharge = $chargement && (string) $existante['statut'] === 'retour'
                    && in_array($statut, ['charge', 'manquant'], true)
                    && $this->retourDUneAutreTournee($existante, $tourneeId);
                // Échec annulé : seul un colis « retour » de cet arrêt revient « chargé » ou « attendu ».
                $annulation = $echecAnnulable && (string) $existante['statut'] === 'retour'
                    && $existante['arret_id'] !== null && (string) $existante['arret_id'] === $arretId
                    && in_array($statut, ['charge', 'attendu'], true);
                // Signalement corrigé avant la fin : les bacs refusés à cet arrêt redeviennent à remettre.
                $retabli = $echecAnnulable && (string) $existante['statut'] === 'refuse' && $statut === 'charge'
                    && in_array($existante['motif'], self::MOTIFS_SIGNALEMENT, true)
                    && $existante['arret_id'] !== null && (string) $existante['arret_id'] === $arretId;
                // Livraison en cours : une palette déjà traitée puis notée « manquante » au même arrêt le devient.
                $absente = $echecAnnulable && $nature === 'palette' && $statut === 'manquant'
                    && in_array((string) $existante['statut'], ['livre', 'refuse', 'avarie', 'retour'], true)
                    && $existante['arret_id'] !== null && (string) $existante['arret_id'] === $arretId;
                // Collecte en cours (ou verrouillage en cours) : collecte <-> manquant au même arrêt.
                $correctionCollecte = $estCollecte && !$chargement
                    && in_array((string) $existante['statut'], ['collecte', 'manquant', 'attendu'], true)
                    && in_array($statut, ['collecte', 'manquant', 'attendu'], true)
                    && ($existante['arret_id'] === null || (string) $existante['arret_id'] === $arretId);
                // Un statut final ne recule jamais (envois reçus dans le désordre).
                if (!$recharge && !$annulation && !$retabli && !$absente && !$correctionCollecte && !$depart && ($chargement || in_array($statut, self::STATUTS_DEPART, true))) {
                    continue;
                }
                $this->run(
                    'UPDATE unites SET statut = ?, motif = ?, note = ?, statut_le = ?, tournee_id = COALESCE(?, tournee_id), arret_id = COALESCE(?, arret_id), lieu_id = COALESCE(lieu_id, ?),
                     zone = COALESCE(?, zone), surveille = COALESCE(?, surveille), scelle_depart = COALESCE(?, scelle_depart), scelle_arrivee = COALESCE(?, scelle_arrivee),
                     rendu_le = IF(?, NULL, rendu_le)
                     WHERE entreprise_id = ? AND id = ?',
                    [$statut, $motif, $note, $statutLe, $annulation && $statut === 'attendu' ? null : $tourneeId, $arretId, $lieuArret,
                        $zone, $surveille === null ? null : (int) $surveille, $scelleDepart, $scelleArrivee, (int) $recharge, $this->entreprise(), $existante['id']]
                );
                // La zone du téléphone est gardée (il peut avoir travaillé hors ligne) ; l'écart est journalisé.
                if ($zone !== null && $existante['zone'] !== null && $zone !== (string) $existante['zone']) {
                    $zonesEcartees[] = $code;
                }
                if (!$chargement && $autrePoint) {
                    $remisAilleurs[] = $code;
                }
            } catch (\PDOException $erreur) {
                $ignorees[] = 'écriture impossible : ' . $code;
                if ($statut === 'livre') {
                    $livreesIgnorees[] = $code;
                }
            }
        }

        return $ignorees;
    }

    /**
     * Le retour vient-il d'une autre tournée ? Sans tournée (colis jamais chargé), celle de l'arrêt fait foi.
     *
     * @param array<string, mixed> $unite
     */
    public function retourDUneAutreTournee(array $unite, ?string $tourneeId): bool
    {
        $origine = $unite['tournee_id'] ?? null;
        if ($origine === null && ($unite['arret_id'] ?? null) !== null) {
            $origine = $this->fetchOne(
                'SELECT tournee_id FROM arrets WHERE entreprise_id = ? AND id = ?',
                [$this->entreprise(), $unite['arret_id']]
            )['tournee_id'] ?? null;
        }

        return $origine !== null && (string) $origine !== $tourneeId;
    }

    /** Échec d'un arrêt : ses colis encore à remettre repartent au dépôt ; en collecte, les attendues deviennent « manquant ». */
    public function retournerArret(string $date, string $lieuId, string $arretId, string $tourneeId, ?string $motif = null): void
    {
        if ($this->sensDeTournee($tourneeId) === 'collecte') {
            $motifPropre = $motif !== null && trim($motif) !== '' ? mb_substr(trim($motif), 0, 60) : null;
            $this->run(
                "UPDATE unites SET statut = 'manquant', motif = COALESCE(?, motif), arret_id = ?, tournee_id = COALESCE(tournee_id, ?), statut_le = NOW()
                 WHERE entreprise_id = ? AND date = ? AND lieu_id = ? AND sens = 'collecte' AND statut = 'attendu'
                   AND (tournee_id IS NULL OR tournee_id = ?)",
                [$motifPropre, $arretId, $tourneeId, $this->entreprise(), $date, $lieuId, $tourneeId]
            );

            return;
        }
        $this->run(
            "UPDATE unites SET statut = 'retour', arret_id = ?, statut_le = NOW()
             WHERE entreprise_id = ? AND date = ? AND lieu_id = ? AND sens <> 'collecte' AND statut IN ('attendu', 'charge')
               AND (tournee_id IS NULL OR tournee_id = ?)",
            [$arretId, $this->entreprise(), $date, $lieuId, $tourneeId]
        );
    }

    /** Annulation d'un échec : les colis reviennent « chargé » ou « attendu » ; en collecte, « attendu ». */
    public function annulerRetourArret(string $arretId): void
    {
        $this->run(
            "UPDATE unites SET statut = 'attendu', motif = NULL, statut_le = NOW()
             WHERE entreprise_id = ? AND arret_id = ? AND sens = 'collecte' AND statut = 'manquant'",
            [$this->entreprise(), $arretId]
        );
        $this->run(
            "UPDATE unites SET statut = IF(tournee_id IS NULL, 'attendu', 'charge'), statut_le = NOW()
             WHERE entreprise_id = ? AND arret_id = ? AND sens <> 'collecte' AND statut = 'retour'",
            [$this->entreprise(), $arretId]
        );
    }

    /**
     * Pointage au dépôt (collecte uniquement) : écrit seulement `depot_etat`, `depot_le` et `depot_note`
     * sur une unité `collecte` de cette tournée. Les lignes dont la livraison n'est pas encore arrivée
     * sont retournées pour être gardées dans `chargements.reponses` et réappliquées au verrouillage.
     *
     * @param list<mixed> $lignes
     * @return list<array{id: ?string, code: string, depot_etat: string, depot_le: string, depot_note: ?string}>
     */
    public function appliquerDepot(array $lignes, string $tourneeId): array
    {
        $enAttente = [];
        foreach (array_slice($lignes, 0, 1500) as $brute) {
            if (!is_array($brute)) {
                continue;
            }
            $etat = is_string($brute['depot_etat'] ?? null) ? $brute['depot_etat'] : '';
            if (!in_array($etat, self::DEPOT_ETATS, true)) {
                continue;
            }
            $id = is_string($brute['id'] ?? null) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $brute['id']) === 1
                ? strtolower($brute['id']) : null;
            $code = is_string($brute['code'] ?? null) ? mb_substr(CodeCollecte::normaliser($brute['code']), 0, 64) : '';
            if ($id === null && $code === '') {
                continue;
            }
            $note = is_string($brute['depot_note'] ?? null) && trim($brute['depot_note']) !== '' ? mb_substr(trim($brute['depot_note']), 0, 200) : null;
            $instant = is_string($brute['depot_le'] ?? null) ? strtotime($brute['depot_le']) : false;
            $depotLe = $instant === false ? date('Y-m-d H:i:s') : date('Y-m-d H:i:s', $instant);

            $cible = null;
            if ($id !== null) {
                $cible = $this->fetchOne(
                    "SELECT id FROM unites WHERE entreprise_id = ? AND id = ? AND tournee_id = ? AND sens = 'collecte' AND statut = 'collecte'",
                    [$this->entreprise(), $id, $tourneeId]
                );
            }
            if ($cible === null && $code !== '') {
                $cible = $this->fetchOne(
                    "SELECT id FROM unites WHERE entreprise_id = ? AND code = ? AND tournee_id = ? AND sens = 'collecte' AND statut = 'collecte'",
                    [$this->entreprise(), $code, $tourneeId]
                );
            }
            if ($cible === null) {
                $enAttente[] = ['id' => $id, 'code' => $code, 'depot_etat' => $etat, 'depot_le' => $depotLe, 'depot_note' => $note];
                continue;
            }
            $this->run(
                'UPDATE unites SET depot_etat = ?, depot_le = ?, depot_note = ? WHERE entreprise_id = ? AND id = ?',
                [$etat, $depotLe, $note, $this->entreprise(), $cible['id']]
            );
        }

        return $enAttente;
    }

    /**
     * Supprime des unités imprévues retirées avant signature (collecte, source scan, cet arrêt uniquement).
     *
     * @param list<string> $ids
     */
    public function supprimerImprevuesCollecte(array $ids, string $arretId): int
    {
        $propres = [];
        foreach (array_slice($ids, 0, 200) as $id) {
            if (is_string($id) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $id) === 1) {
                $propres[] = strtolower($id);
            }
        }
        if ($propres === []) {
            return 0;
        }
        $propres = array_values(array_unique($propres));
        $marques = implode(', ', array_fill(0, count($propres), '?'));

        return $this->run(
            "DELETE FROM unites
             WHERE entreprise_id = ? AND arret_id = ? AND sens = 'collecte' AND source = 'scan'
               AND id IN ($marques)",
            [$this->entreprise(), $arretId, ...$propres]
        )->rowCount();
    }

    /** Fin de tournée : les colis chargés et non remis repartent au dépôt (aucun effet en collecte). */
    public function ramenerNonRemis(string $tourneeId): void
    {
        $this->run(
            "UPDATE unites SET statut = 'retour', statut_le = NOW() WHERE entreprise_id = ? AND tournee_id = ? AND statut = 'charge' AND sens <> 'collecte'",
            [$this->entreprise(), $tourneeId]
        );
    }

    /** Réouverture : les retours sans arrêt (hors échec) redeviennent « chargé » (aucun effet en collecte). */
    public function reprendreNonRemis(string $tourneeId): void
    {
        $this->run(
            "UPDATE unites SET statut = 'charge', statut_le = NOW()
             WHERE entreprise_id = ? AND tournee_id = ? AND statut = 'retour' AND arret_id IS NULL AND sens <> 'collecte'",
            [$this->entreprise(), $tourneeId]
        );
    }

    private function idPris(string $id): bool
    {
        return $this->fetchOne('SELECT 1 AS n FROM unites WHERE id = ?', [$id]) !== null;
    }

    /** La table existe-t-elle ? Sans la migration 026, le suivi des tournées garde son comportement. */
    public static function tablePresente(\PDO $pdo): bool
    {
        static $presente = null;
        if ($presente === null) {
            $st = $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'unites'");
            $presente = (int) $st->fetchColumn() === 1;
        }

        return $presente;
    }
}
