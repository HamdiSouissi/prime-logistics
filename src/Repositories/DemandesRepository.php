<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Services\Livraison\CodeCollecte;

/**
 * V1.7.0.5 — Demandes d'enlèvement, séries hebdomadaires et créneaux effectifs par date.
 */
final class DemandesRepository extends Repository
{
    public static function tablePresente(\PDO $pdo): bool
    {
        static $presente = null;
        if ($presente === null) {
            $st = $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demandes_enlevement'");
            $presente = (int) $st->fetchColumn() === 1;
        }

        return $presente;
    }

    /**
     * Seule source serveur du créneau effectif d'un ensemble de points à une date donnée.
     * Le créneau d'une demande active remplace celui du point pour cette date uniquement.
     *
     * @param list<string> $lieuIds
     * @return array<string, array{demande_id: string, creneau_debut: ?string, creneau_fin: ?string, email: ?string, consigne: ?string}>
     */
    public static function creneauxEffectifs(\PDO $pdo, string $entrepriseId, string $date, array $lieuIds): array
    {
        if ($lieuIds === [] || !self::tablePresente($pdo)) {
            return [];
        }
        $ids = array_values(array_unique(array_filter($lieuIds, static fn (mixed $v): bool => is_string($v) && $v !== '')));
        if ($ids === []) {
            return [];
        }
        $marques = implode(', ', array_fill(0, count($ids), '?'));
        $st = $pdo->prepare(
            "SELECT id, lieu_id, creneau_debut, creneau_fin, email, consigne
             FROM demandes_enlevement
             WHERE entreprise_id = ? AND date = ? AND statut = 'active' AND lieu_id IN ($marques)"
        );
        $st->execute([$entrepriseId, $date, ...$ids]);
        $map = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $map[(string) $r['lieu_id']] = [
                'demande_id' => (string) $r['id'],
                'creneau_debut' => $r['creneau_debut'] !== null ? substr((string) $r['creneau_debut'], 0, 5) : null,
                'creneau_fin' => $r['creneau_fin'] !== null ? substr((string) $r['creneau_fin'], 0, 5) : null,
                'email' => $r['email'],
                'consigne' => $r['consigne'],
            ];
        }

        return $map;
    }

    /**
     * Applique le créneau effectif d'une date sur une liste de points (sans jamais modifier la table `lieux`).
     *
     * @param list<array<string, mixed>> $lignes
     * @return list<array<string, mixed>>
     */
    public static function appliquerCreneauxEffectifs(\PDO $pdo, string $entrepriseId, string $date, array $lignes, string $cleLieu = 'id'): array
    {
        if ($lignes === [] || !self::tablePresente($pdo)) {
            return $lignes;
        }
        $ids = [];
        foreach ($lignes as $l) {
            if (!empty($l[$cleLieu])) {
                $ids[] = (string) $l[$cleLieu];
            }
        }
        $effectifs = self::creneauxEffectifs($pdo, $entrepriseId, $date, $ids);
        if ($effectifs === []) {
            return $lignes;
        }
        foreach ($lignes as $i => $l) {
            $lieuId = isset($l[$cleLieu]) ? (string) $l[$cleLieu] : '';
            if ($lieuId === '' || !isset($effectifs[$lieuId])) {
                continue;
            }
            $d = $effectifs[$lieuId];
            if ($d['creneau_debut'] !== null || $d['creneau_fin'] !== null) {
                $lignes[$i]['creneau_debut'] = $d['creneau_debut'];
                $lignes[$i]['creneau_fin'] = $d['creneau_fin'];
            }
            if ($d['consigne'] !== null && $d['consigne'] !== '') {
                $lignes[$i]['demande_consigne'] = $d['consigne'];
            }
            if ($d['email'] !== null && $d['email'] !== '') {
                $lignes[$i]['demande_email'] = $d['email'];
            }
        }

        return $lignes;
    }

    /**
     * Répartit un poids total en grammes entre $nombre unités, le reste sur la dernière.
     *
     * @return list<?int>
     */
    public static function repartirPoidsG(?int $poidsTotalG, int $nombre): array
    {
        $n = max(1, $nombre);
        if ($poidsTotalG === null) {
            return array_fill(0, $n, null);
        }
        $total = max(0, $poidsTotalG);
        $base = intdiv($total, $n);
        $reste = $total - $base * $n;
        $out = [];
        for ($i = 0; $i < $n; $i++) {
            $out[] = $i === $n - 1 ? $base + $reste : $base;
        }

        return $out;
    }

    public function trouver(string $id): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM demandes_enlevement WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $id]
        );
    }

    public function parLieuEtDate(string $lieuId, string $date): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM demandes_enlevement WHERE entreprise_id = ? AND lieu_id = ? AND date = ?',
            [$this->entreprise(), $lieuId, $date]
        );
    }

    public function trouverSerie(string $serieId): ?array
    {
        return $this->fetchOne(
            'SELECT * FROM demandes_series WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $serieId]
        );
    }

    /**
     * Demandes actives d'un jour avec le point associé.
     *
     * @return list<array<string, mixed>>
     */
    public function listeJour(string $date): array
    {
        return $this->fetchAll(
            "SELECT d.id, d.lieu_id, d.date, d.creneau_debut, d.creneau_fin, d.email, d.consigne, d.serie_id, d.statut,
                    l.nom AS point_nom, l.adresse AS point_adresse, l.numero AS point_numero, l.type AS point_type,
                    l.telephone AS point_telephone, l.email AS point_email, l.lat AS point_lat, l.lng AS point_lng
             FROM demandes_enlevement d
             LEFT JOIN lieux l ON l.id = d.lieu_id AND l.entreprise_id = d.entreprise_id
             WHERE d.entreprise_id = ? AND d.date = ? AND d.statut = 'active'
             ORDER BY COALESCE(d.creneau_debut, '23:59:59'), l.nom",
            [$this->entreprise(), $date]
        );
    }

    /**
     * Demandes passées actives jamais visitées (aucune unité collectée, aucun arrêt terminé/échec).
     *
     * @return list<array<string, mixed>>
     */
    public function passeesNonVisitees(string $avantDate): array
    {
        return $this->fetchAll(
            "SELECT d.id, d.lieu_id, d.date, d.creneau_debut, d.creneau_fin, d.email, d.consigne, d.serie_id,
                    l.nom AS point_nom, l.adresse AS point_adresse, l.type AS point_type,
                    (SELECT COUNT(*) FROM unites u WHERE u.entreprise_id = d.entreprise_id AND u.demande_id = d.id AND u.statut = 'attendu') AS nb_unites
             FROM demandes_enlevement d
             LEFT JOIN lieux l ON l.id = d.lieu_id AND l.entreprise_id = d.entreprise_id
             WHERE d.entreprise_id = ? AND d.date < ? AND d.statut = 'active'
               AND EXISTS (
                 SELECT 1 FROM unites u WHERE u.entreprise_id = d.entreprise_id AND u.demande_id = d.id AND u.statut = 'attendu'
               )
               AND NOT EXISTS (
                 SELECT 1 FROM unites u WHERE u.entreprise_id = d.entreprise_id AND u.demande_id = d.id AND u.statut <> 'attendu'
               )
               AND NOT EXISTS (
                 SELECT 1 FROM arrets a
                 JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
                 WHERE a.entreprise_id = d.entreprise_id AND a.lieu_id = d.lieu_id AND t.date = d.date AND a.statut IN ('livre', 'echec')
               )
               AND NOT EXISTS (
                 SELECT 1 FROM demandes_enlevement d2
                 WHERE d2.entreprise_id = d.entreprise_id AND d2.lieu_id = d.lieu_id AND d2.date > d.date AND d2.statut = 'active'
               )
             ORDER BY d.date DESC, l.nom LIMIT 200",
            [$this->entreprise(), $avantDate]
        );
    }

    /**
     * Crée ou réactive une demande d'enlèvement pour (lieu, date).
     * Pour une demande déjà active, seuls les champs vides sont complétés.
     *
     * @param array<string, mixed> $d
     */
    public function creerOuActiver(array $d): string
    {
        $exist = $this->parLieuEtDate((string) $d['lieu_id'], (string) $d['date']);
        if ($exist !== null) {
            if (($exist['statut'] ?? '') === 'active') {
                $sansCreneau = ($exist['creneau_debut'] === null || $exist['creneau_debut'] === '')
                    && ($exist['creneau_fin'] === null || $exist['creneau_fin'] === '');
                $deb = $sansCreneau ? ($d['creneau_debut'] ?? null) : $exist['creneau_debut'];
                $fin = $sansCreneau ? ($d['creneau_fin'] ?? null) : $exist['creneau_fin'];
                $email = trim((string) ($exist['email'] ?? '')) !== '' ? $exist['email'] : ($d['email'] ?? null);
                $consigne = trim((string) ($exist['consigne'] ?? '')) !== '' ? $exist['consigne'] : ($d['consigne'] ?? null);
                $this->run(
                    'UPDATE demandes_enlevement
                     SET creneau_debut = ?, creneau_fin = ?, email = ?, consigne = ?, serie_id = COALESCE(serie_id, ?)
                     WHERE entreprise_id = ? AND id = ?',
                    [$deb, $fin, $email, $consigne, $d['serie_id'] ?? null, $this->entreprise(), $exist['id']]
                );

                return (string) $exist['id'];
            }
            $this->run(
                "UPDATE demandes_enlevement
                 SET creneau_debut = ?, creneau_fin = ?, email = ?, consigne = ?, serie_id = COALESCE(?, serie_id), statut = 'active'
                 WHERE entreprise_id = ? AND id = ?",
                [
                    $d['creneau_debut'] ?? null,
                    $d['creneau_fin'] ?? null,
                    $d['email'] ?? null,
                    $d['consigne'] ?? null,
                    $d['serie_id'] ?? null,
                    $this->entreprise(),
                    $exist['id'],
                ]
            );

            return (string) $exist['id'];
        }
        $id = self::uuid();
        $this->run(
            "INSERT INTO demandes_enlevement (id, entreprise_id, lieu_id, date, creneau_debut, creneau_fin, email, consigne, serie_id, statut)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')",
            [
                $id,
                $this->entreprise(),
                $d['lieu_id'],
                $d['date'],
                $d['creneau_debut'] ?? null,
                $d['creneau_fin'] ?? null,
                $d['email'] ?? null,
                $d['consigne'] ?? null,
                $d['serie_id'] ?? null,
            ]
        );

        return $id;
    }

    /** @param array<string, mixed> $d */
    public function mettreAJour(string $id, array $d): void
    {
        if (isset($d['date']) && is_string($d['date']) && $d['date'] !== '') {
            $this->run(
                'UPDATE demandes_enlevement SET date = ?, creneau_debut = ?, creneau_fin = ?, email = ?, consigne = ?, serie_id = ?
                 WHERE entreprise_id = ? AND id = ?',
                [
                    $d['date'],
                    $d['creneau_debut'] ?? null,
                    $d['creneau_fin'] ?? null,
                    $d['email'] ?? null,
                    $d['consigne'] ?? null,
                    $d['serie_id'] ?? null,
                    $this->entreprise(),
                    $id,
                ]
            );

            return;
        }
        $this->run(
            'UPDATE demandes_enlevement SET creneau_debut = ?, creneau_fin = ?, email = ?, consigne = ?, serie_id = ?
             WHERE entreprise_id = ? AND id = ?',
            [
                $d['creneau_debut'] ?? null,
                $d['creneau_fin'] ?? null,
                $d['email'] ?? null,
                $d['consigne'] ?? null,
                $d['serie_id'] ?? null,
                $this->entreprise(),
                $id,
            ]
        );
    }

    /** Supprime une demande annulée (et sans unité traitée) à une date donnée avant un déplacement. */
    public function supprimerAnnuleePourLieuDate(string $lieuId, string $date): void
    {
        $exist = $this->parLieuEtDate($lieuId, $date);
        if ($exist !== null && ($exist['statut'] ?? '') === 'annulee' && !$this->aDesUnitesNonAttendues((string) $exist['id'])) {
            $this->supprimerUnitesAttendues((string) $exist['id']);
            $this->run(
                'DELETE FROM demandes_enlevement WHERE entreprise_id = ? AND id = ?',
                [$this->entreprise(), $exist['id']]
            );
        }
    }

    /** Déplace les unités encore « attendu » d'une demande vers une autre demande et/ou date. */
    public function deplacerUnitesAttendues(string $sourceDemandeId, string $cibleDemandeId, string $nouvelleDate): void
    {
        $this->run(
            "UPDATE unites SET demande_id = ?, date = ? WHERE entreprise_id = ? AND demande_id = ? AND statut = 'attendu'",
            [$cibleDemandeId, $nouvelleDate, $this->entreprise(), $sourceDemandeId]
        );
    }

    /**
     * Synchronise les unités « attendu » d'une demande lors d'une modification :
     * garde l'identifiant et le code des unités conservées, supprime celles retirées, crée les nouvelles.
     *
     * @param list<array{contenu: ?string, nombre: int, poids_g: ?int, code?: ?string, ids?: list<string>}> $lignes
     * @return list<string> codes conservés et créés
     */
    public function synchroniserUnitesPourDemande(
        string $demandeId,
        string $lieuId,
        string $date,
        array $lignes,
        string $source = 'saisie',
        bool $conserverAutres = false
    ): array {
        $unitesRepo = new UnitesRepository($this->pdo, $this->entreprise());
        $actuelles = $this->fetchAll(
            "SELECT id, code, libelle, poids_g, date FROM unites WHERE entreprise_id = ? AND demande_id = ? AND statut = 'attendu'",
            [$this->entreprise(), $demandeId]
        );
        $parId = [];
        foreach ($actuelles as $u) {
            $parId[(string) $u['id']] = $u;
        }

        $gardees = [];
        $codes = [];
        foreach ($lignes as $ligne) {
            $nb = max(1, min(200, (int) ($ligne['nombre'] ?? 1)));
            $poidsParUnite = self::repartirPoidsG(
                isset($ligne['poids_g']) && $ligne['poids_g'] !== null ? (int) $ligne['poids_g'] : null,
                $nb
            );
            $idsDemandes = is_array($ligne['ids'] ?? null) ? $ligne['ids'] : [];
            $reutilisees = [];
            foreach ($idsDemandes as $uid) {
                if (count($reutilisees) >= $nb) {
                    break;
                }
                if (is_string($uid) && isset($parId[$uid]) && !isset($gardees[$uid])) {
                    $gardees[$uid] = true;
                    $reutilisees[] = $parId[$uid];
                }
            }
            $contenu = $ligne['contenu'] ?? null;
            foreach ($reutilisees as $idx => $u) {
                $poidsCible = $poidsParUnite[$idx];
                $poidsActuel = $u['poids_g'] !== null ? (int) $u['poids_g'] : null;
                $libelleActuel = $u['libelle'] !== null ? (string) $u['libelle'] : null;
                if ($libelleActuel !== $contenu || $poidsActuel !== $poidsCible || (string) $u['date'] !== $date) {
                    $this->run(
                        'UPDATE unites SET libelle = ?, poids_g = ?, date = ? WHERE entreprise_id = ? AND id = ?',
                        [$contenu, $poidsCible, $date, $this->entreprise(), $u['id']]
                    );
                }
                $codes[] = (string) $u['code'];
            }
            for ($i = count($reutilisees); $i < $nb; $i++) {
                $codeFourni = $nb === 1 && is_string($ligne['code'] ?? null) && trim($ligne['code']) !== ''
                    ? CodeCollecte::normaliser($ligne['code'])
                    : '';
                $code = $codeFourni !== '' && $unitesRepo->parCode($date, $codeFourni) === null
                    ? $codeFourni
                    : CodeCollecte::genererUnique(static fn (string $c): bool => $unitesRepo->parCode($date, $c) !== null);
                $unitesRepo->creer([
                    'lieu_id' => $lieuId,
                    'demande_id' => $demandeId,
                    'date' => $date,
                    'sens' => 'collecte',
                    'nature' => 'colis',
                    'code' => $code,
                    'libelle' => $contenu,
                    'poids_g' => $poidsParUnite[$i],
                    'statut' => 'attendu',
                    'source' => $source,
                ]);
                $codes[] = $code;
            }
        }

        if (!$conserverAutres) {
            foreach ($parId as $uid => $_) {
                if (!isset($gardees[$uid])) {
                    $this->run(
                        "DELETE FROM unites WHERE entreprise_id = ? AND id = ? AND statut = 'attendu'",
                        [$this->entreprise(), $uid]
                    );
                }
            }
        }

        return $codes;
    }

    /**
     * Crée les unités attendues d'une demande à partir de lignes {contenu, nombre, poids_g, code?}.
     *
     * @param list<array{contenu: ?string, nombre: int, poids_g: ?int, code?: ?string}> $lignes
     * @return list<string> codes créés
     */
    public function creerUnitesPourDemande(string $demandeId, string $lieuId, string $date, array $lignes, string $source = 'saisie'): array
    {
        $unitesRepo = new UnitesRepository($this->pdo, $this->entreprise());
        $codes = [];
        foreach ($lignes as $ligne) {
            $nb = max(1, min(200, (int) ($ligne['nombre'] ?? 1)));
            $poidsParUnite = self::repartirPoidsG(
                isset($ligne['poids_g']) && $ligne['poids_g'] !== null ? (int) $ligne['poids_g'] : null,
                $nb
            );
            for ($i = 0; $i < $nb; $i++) {
                $codeFourni = $nb === 1 && is_string($ligne['code'] ?? null) && trim($ligne['code']) !== ''
                    ? CodeCollecte::normaliser($ligne['code'])
                    : '';
                $code = $codeFourni !== '' && $unitesRepo->parCode($date, $codeFourni) === null
                    ? $codeFourni
                    : CodeCollecte::genererUnique(static fn (string $c): bool => $unitesRepo->parCode($date, $c) !== null);
                $unitesRepo->creer([
                    'lieu_id' => $lieuId,
                    'demande_id' => $demandeId,
                    'date' => $date,
                    'sens' => 'collecte',
                    'nature' => 'colis',
                    'code' => $code,
                    'libelle' => $ligne['contenu'] ?? null,
                    'poids_g' => $poidsParUnite[$i],
                    'statut' => 'attendu',
                    'source' => $source,
                ]);
                $codes[] = $code;
            }
        }

        return $codes;
    }

    /** Supprime les unités encore « attendu » d'une demande. */
    public function supprimerUnitesAttendues(string $demandeId): int
    {
        return $this->run(
            "DELETE FROM unites WHERE entreprise_id = ? AND demande_id = ? AND statut = 'attendu'",
            [$this->entreprise(), $demandeId]
        )->rowCount();
    }

    public function aDesUnitesNonAttendues(string $demandeId): bool
    {
        return $this->fetchOne(
            "SELECT 1 AS n FROM unites WHERE entreprise_id = ? AND demande_id = ? AND statut <> 'attendu' LIMIT 1",
            [$this->entreprise(), $demandeId]
        ) !== null;
    }

    /** Annule une demande (les unités déjà collectées/manquantes ne sont pas touchées). */
    public function annulerDemande(string $demandeId): bool
    {
        $this->supprimerUnitesAttendues($demandeId);
        if ($this->aDesUnitesNonAttendues($demandeId)) {
            return false;
        }
        $this->run(
            "UPDATE demandes_enlevement SET statut = 'annulee' WHERE entreprise_id = ? AND id = ?",
            [$this->entreprise(), $demandeId]
        );

        return true;
    }

    /**
     * Crée ou met à jour une série hebdomadaire.
     *
     * @param array<string, mixed> $s
     */
    public function sauvegarderSerie(?string $serieId, array $s): string
    {
        $json = json_encode($s['unites'], JSON_UNESCAPED_UNICODE);
        if ($serieId !== null && $this->trouverSerie($serieId) !== null) {
            $this->run(
                'UPDATE demandes_series SET jour_semaine = ?, creneau_debut = ?, creneau_fin = ?, email = ?, consigne = ?, unites = ?, debut = ?, arretee_le = NULL
                 WHERE entreprise_id = ? AND id = ?',
                [
                    $s['jour_semaine'], $s['creneau_debut'] ?? null, $s['creneau_fin'] ?? null,
                    $s['email'] ?? null, $s['consigne'] ?? null, $json, $s['debut'], $this->entreprise(), $serieId,
                ]
            );

            return $serieId;
        }
        $id = self::uuid();
        $this->run(
            'INSERT INTO demandes_series (id, entreprise_id, lieu_id, jour_semaine, creneau_debut, creneau_fin, email, consigne, unites, debut)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $id, $this->entreprise(), $s['lieu_id'], $s['jour_semaine'],
                $s['creneau_debut'] ?? null, $s['creneau_fin'] ?? null,
                $s['email'] ?? null, $s['consigne'] ?? null, $json, $s['debut'],
            ]
        );

        return $id;
    }

    /** Arrête une série et retire les demandes futures non commencées. */
    public function arreterSerie(string $serieId, string $apresDate): void
    {
        $this->run(
            'UPDATE demandes_series SET arretee_le = NOW() WHERE entreprise_id = ? AND id = ?',
            [$this->entreprise(), $serieId]
        );
        $futures = $this->fetchAll(
            "SELECT id FROM demandes_enlevement WHERE entreprise_id = ? AND serie_id = ? AND date > ? AND statut = 'active'",
            [$this->entreprise(), $serieId, $apresDate]
        );
        foreach ($futures as $f) {
            $fid = (string) $f['id'];
            if (!$this->aDesUnitesNonAttendues($fid)) {
                $this->supprimerUnitesAttendues($fid);
                $this->run(
                    'DELETE FROM demandes_enlevement WHERE entreprise_id = ? AND id = ?',
                    [$this->entreprise(), $fid]
                );
            }
        }
    }

    /**
     * Met à jour les demandes futures non commencées d'une série (modification « Toutes les suivantes »).
     * - Même jour de la semaine : chaque demande future garde sa propre date et prend les nouveaux champs/unités.
     * - Jour changé : supprime les demandes futures non commencées de l'ancien jour (genererOccurrencesSeries créera les nouvelles).
     */
    public function mettreAJourFuturesSerie(
        string $serieId,
        string $apresDate,
        array $d,
        array $lignes,
        bool $jourChange = false,
        ?string $exclureDemandeId = null
    ): void {
        $futures = $this->fetchAll(
            "SELECT id, lieu_id, date FROM demandes_enlevement WHERE entreprise_id = ? AND serie_id = ? AND date > ? AND statut = 'active'",
            [$this->entreprise(), $serieId, $apresDate]
        );
        $champsSansDate = $d;
        unset($champsSansDate['date']);
        foreach ($futures as $f) {
            $fid = (string) $f['id'];
            if ($exclureDemandeId !== null && $fid === $exclureDemandeId) {
                continue;
            }
            if ($this->aDesUnitesNonAttendues($fid)) {
                continue;
            }
            if ($jourChange) {
                $this->supprimerUnitesAttendues($fid);
                $this->run(
                    'DELETE FROM demandes_enlevement WHERE entreprise_id = ? AND id = ?',
                    [$this->entreprise(), $fid]
                );
                continue;
            }
            $this->mettreAJour($fid, $champsSansDate + ['serie_id' => $serieId]);
            $this->supprimerUnitesAttendues($fid);
            $this->creerUnitesPourDemande($fid, (string) $f['lieu_id'], (string) $f['date'], $lignes);
        }
    }

    /**
     * Génère les demandes manquantes des 4 prochaines semaines pour toutes les séries actives.
     * Idempotent : une date déjà présente (même `annulee`) n'est jamais recréée.
     */
    public function genererOccurrencesSeries(string $depuisDate, int $semaines = 4): int
    {
        if (!self::tablePresente($this->pdo)) {
            return 0;
        }
        $series = $this->fetchAll(
            'SELECT * FROM demandes_series WHERE entreprise_id = ? AND arretee_le IS NULL',
            [$this->entreprise()]
        );
        if ($series === []) {
            return 0;
        }
        $debutFenetre = new \DateTimeImmutable($depuisDate);
        $finFenetre = $debutFenetre->modify('+' . ($semaines * 7) . ' days');
        $crees = 0;

        foreach ($series as $s) {
            $jour = (int) $s['jour_semaine'];
            if ($jour < 1 || $jour > 7) {
                continue;
            }
            $debutSerie = new \DateTimeImmutable((string) $s['debut']);
            $cur = $debutSerie > $debutFenetre ? $debutSerie : $debutFenetre;
            $ecart = ($jour - (int) $cur->format('N') + 7) % 7;
            $cur = $cur->modify('+' . $ecart . ' days');
            $lignes = json_decode((string) $s['unites'], true);
            if (!is_array($lignes) || $lignes === []) {
                continue;
            }
            while ($cur <= $finFenetre) {
                $dStr = $cur->format('Y-m-d');
                // Toute ligne existante (active OU annulee) bloque la recréation.
                $exist = $this->parLieuEtDate((string) $s['lieu_id'], $dStr);
                if ($exist === null) {
                    $id = self::uuid();
                    try {
                        $this->run(
                            "INSERT INTO demandes_enlevement (id, entreprise_id, lieu_id, date, creneau_debut, creneau_fin, email, consigne, serie_id, statut)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')",
                            [
                                $id, $this->entreprise(), $s['lieu_id'], $dStr,
                                $s['creneau_debut'], $s['creneau_fin'], $s['email'], $s['consigne'], $s['id'],
                            ]
                        );
                        $this->creerUnitesPourDemande($id, (string) $s['lieu_id'], $dStr, $lignes);
                        $crees++;
                    } catch (\PDOException $e) {
                        if (($e->errorInfo[1] ?? null) !== 1062) {
                            throw $e;
                        }
                    }
                }
                $cur = $cur->modify('+7 days');
            }
        }

        return $crees;
    }
}
