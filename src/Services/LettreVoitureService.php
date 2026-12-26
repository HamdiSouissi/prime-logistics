<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Repositories\SignalementsRepository;
use PrimeLogistics\Repositories\PointsAffectationRepository;
use PrimeLogistics\Services\Livraison\ConfigurationLivraison;
use PrimeLogistics\Repositories\Repository;

/**
 * V1.6 — Lettre de voiture (transport routier intérieur, compte d'autrui — arrêté du 9 novembre 1999 modifié).
 * Aucune valeur n'est jamais inventée : une mention obligatoire manquante bloque la génération (LV_INCOMPLETE).
 * Le texte ne prétend à aucune certification ni conformité.
 */
final class LettreVoitureService
{
    /** Champs du profil de transport (colonnes de profils_transport). */
    public const CHAMPS = [
        'conducteur_nom', 'conducteur_prenom', 'conducteur_telephone',
        'immatriculation', 'marque_modele', 'type_vehicule', 'remorque_immatriculation', 'ptac_kg', 'charge_utile_kg', 'temperature_consigne',
        'societe_nom', 'societe_adresse', 'societe_cp', 'societe_ville', 'societe_siren', 'societe_tva', 'societe_licence', 'societe_telephone', 'societe_email',
        'expediteur_nom', 'chargement_adresse', 'marchandise_nature',
    ];

    /** Champs pouvant être réglés en valeur commune par le bureau. */
    public const CHAMPS_COMMUNS = [
        'societe_nom', 'societe_adresse', 'societe_cp', 'societe_ville', 'societe_siren', 'societe_tva', 'societe_licence', 'societe_telephone', 'societe_email',
        'expediteur_nom', 'chargement_adresse', 'marchandise_nature',
    ];

    private const NUMERIQUES = ['ptac_kg', 'charge_utile_kg'];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly string $entrepriseId,
        private readonly string $mediaRacine = ''
    ) {
    }

    /** @return array<string, mixed>|null */
    private function ligne(string $sql, array $params = []): ?array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($params);
        $r = $st->fetch(\PDO::FETCH_ASSOC);

        return $r === false ? null : $r;
    }

    /** @return list<array<string, mixed>> */
    private function lignes(string $sql, array $params = []): array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($params);

        return $st->fetchAll(\PDO::FETCH_ASSOC);
    }

    // ------------------------------------------------------------------ Validation

    public static function sirenValide(string $siren): bool
    {
        if (preg_match('/^\d{9}$/', $siren) !== 1) {
            return false;
        }
        $somme = 0;
        for ($i = 0; $i < 9; $i++) {
            $n = (int) $siren[8 - $i];
            if ($i % 2 === 1) {
                $n *= 2;
                if ($n > 9) {
                    $n -= 9;
                }
            }
            $somme += $n;
        }

        return $somme % 10 === 0;
    }

    public static function tvaValide(string $tva): bool
    {
        return preg_match('/^FR[0-9A-Z]{11}$/', $tva) === 1;
    }

    /** Immatriculation normalisée en majuscules ; renvoie null si le format n'est pas reconnu. */
    public static function normaliserImmatriculation(string $valeur): ?string
    {
        $v = strtoupper(trim($valeur));
        if (preg_match('/^([A-Z]{2})[- ]?(\d{3})[- ]?([A-Z]{2})$/', $v, $m) === 1) {
            return $m[1] . '-' . $m[2] . '-' . $m[3];
        }
        // Ancien format : 1 à 4 chiffres, 1 à 3 lettres, 2 ou 3 chiffres (département).
        if (preg_match('/^(\d{1,4})[- ]?([A-Z]{1,3})[- ]?(\d{2,3})$/', $v, $m) === 1) {
            return $m[1] . ' ' . $m[2] . ' ' . $m[3];
        }

        return null;
    }

    /**
     * @param array<string, mixed> $entree
     * @return array<string, string|int|null>
     */
    public function nettoyer(array $entree, array $autorises): array
    {
        $propre = [];
        $erreurs = [];
        foreach ($autorises as $champ) {
            if (!array_key_exists($champ, $entree)) {
                continue;
            }
            $brut = $entree[$champ];
            $valeur = is_scalar($brut) ? trim((string) $brut) : '';
            if ($valeur === '') {
                $propre[$champ] = null;
                continue;
            }
            if (in_array($champ, self::NUMERIQUES, true)) {
                if (!ctype_digit($valeur) || (int) $valeur > 100000) {
                    $erreurs[$champ] = 'Indiquez un nombre entier de kilogrammes.';
                    continue;
                }
                $propre[$champ] = (int) $valeur;
                continue;
            }
            $valeur = mb_substr(preg_replace('/\s+/u', ' ', $valeur) ?? $valeur, 0, 250);
            if ($champ === 'societe_siren') {
                $valeur = preg_replace('/\s+/', '', $valeur) ?? $valeur;
                if (!self::sirenValide($valeur)) {
                    $erreurs[$champ] = 'Le SIREN doit comporter 9 chiffres valides.';
                    continue;
                }
            } elseif ($champ === 'societe_tva') {
                $valeur = strtoupper(preg_replace('/\s+/', '', $valeur) ?? $valeur);
                if (!self::tvaValide($valeur)) {
                    $erreurs[$champ] = 'Le numéro de TVA commence par FR et comporte 13 caractères.';
                    continue;
                }
            } elseif (in_array($champ, ['immatriculation', 'remorque_immatriculation'], true)) {
                $norm = self::normaliserImmatriculation($valeur);
                if ($norm === null) {
                    $erreurs[$champ] = 'Format attendu : AB-123-CD.';
                    continue;
                }
                $valeur = $norm;
            } elseif ($champ === 'societe_email' && filter_var($valeur, FILTER_VALIDATE_EMAIL) === false) {
                $erreurs[$champ] = 'Adresse e-mail invalide.';
                continue;
            }
            $propre[$champ] = $valeur;
        }
        if ($erreurs !== []) {
            throw new LettreVoitureException('INVALID_PAYLOAD', 'Certains champs sont invalides.', 422, ['champs' => $erreurs]);
        }

        return $propre;
    }

    // ------------------------------------------------------------------ Profils et valeurs communes

    /** @return array<string, mixed> */
    public function profilBrut(string $utilisateurId): array
    {
        try {
            $r = $this->ligne('SELECT * FROM profils_transport WHERE entreprise_id = ? AND utilisateur_id = ?', [$this->entrepriseId, $utilisateurId]);
        } catch (\PDOException) {
            return [];
        }

        return $r ?? [];
    }

    /** @return array<string, mixed> */
    public function communes(): array
    {
        try {
            $r = $this->ligne('SELECT transport_defaut FROM entreprises WHERE id = ?', [$this->entrepriseId]);
        } catch (\PDOException) {
            return [];
        }
        $json = $r['transport_defaut'] ?? null;
        $d = is_string($json) ? json_decode($json, true) : null;

        return is_array($d) ? $d : [];
    }

    public function utilisateurDeEntreprise(string $utilisateurId): bool
    {
        return $this->ligne('SELECT id FROM utilisateurs WHERE entreprise_id = ? AND id = ?', [$this->entrepriseId, $utilisateurId]) !== null;
    }

    /**
     * Profil lisible par l'écran : valeurs du chauffeur, valeurs communes du bureau, et valeur utilisée.
     *
     * @return array<string, mixed>
     */
    public function profil(string $utilisateurId): array
    {
        $propre = $this->profilBrut($utilisateurId);
        $communes = $this->communes();
        $valeurs = [];
        $effectif = [];
        $communesUtilisees = [];
        foreach (self::CHAMPS as $champ) {
            $v = $propre[$champ] ?? null;
            $valeurs[$champ] = $v === '' ? null : $v;
            $effectif[$champ] = $valeurs[$champ];
            if ($effectif[$champ] === null && in_array($champ, self::CHAMPS_COMMUNS, true)) {
                $c = $communes[$champ] ?? null;
                if (is_string($c) && trim($c) !== '') {
                    $effectif[$champ] = trim($c);
                    $communesUtilisees[] = $champ;
                }
            }
        }
        if (($effectif['chargement_adresse'] ?? null) === null) {
            $e = $this->ligne('SELECT depot_label FROM entreprises WHERE id = ?', [$this->entrepriseId]);
            if (is_string($e['depot_label'] ?? null) && trim((string) $e['depot_label']) !== '') {
                $effectif['chargement_adresse'] = trim((string) $e['depot_label']);
                $communesUtilisees[] = 'chargement_adresse';
            }
        }

        return ['profil' => $valeurs, 'communes' => $communes, 'effectif' => $effectif, 'communes_utilisees' => $communesUtilisees];
    }

    /** @param array<string, mixed> $entree */
    public function enregistrerProfil(string $utilisateurId, array $entree): void
    {
        $propre = $this->nettoyer($entree, self::CHAMPS);
        if ($propre === []) {
            return;
        }
        $colonnes = array_keys($propre);
        $sql = 'INSERT INTO profils_transport (utilisateur_id, entreprise_id, ' . implode(', ', $colonnes) . ') VALUES (?, ?, ' . implode(', ', array_fill(0, count($colonnes), '?')) . ')'
            . ' ON DUPLICATE KEY UPDATE ' . implode(', ', array_map(static fn (string $c): string => "$c = VALUES($c)", $colonnes));
        $this->pdo->prepare($sql)->execute([$utilisateurId, $this->entrepriseId, ...array_values($propre)]);
    }

    /** @param array<string, mixed> $entree */
    public function enregistrerCommunes(array $entree): void
    {
        $propre = array_filter($this->nettoyer($entree, self::CHAMPS_COMMUNS), static fn ($v): bool => $v !== null);
        $this->pdo->prepare('UPDATE entreprises SET transport_defaut = ? WHERE id = ?')
            ->execute([$propre === [] ? null : json_encode($propre, JSON_UNESCAPED_UNICODE), $this->entrepriseId]);
    }

    // ------------------------------------------------------------------ Résolution de la tournée

    /**
     * @param array<string, mixed> $demande {type, tournee_id?, affectation_id?, lieu_id?}
     * @return array{aff: array<string, mixed>, tournee: array<string, mixed>|null}
     */
    private function resoudre(array $demande, string $role, string $utilisateurId): array
    {
        $tourId = is_string($demande['tournee_id'] ?? null) ? trim((string) $demande['tournee_id']) : '';
        $affId = is_string($demande['affectation_id'] ?? null) ? trim((string) $demande['affectation_id']) : '';
        $tournee = null;
        if ($tourId !== '') {
            $tournee = $this->ligne('SELECT * FROM tournees WHERE entreprise_id = ? AND id = ?', [$this->entrepriseId, $tourId]);
            if ($tournee !== null) {
                $affId = $tournee['affectation_id'] !== null ? (string) $tournee['affectation_id'] : $affId;
            } elseif ($affId === '') {
                throw new LettreVoitureException('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
            }
        }
        if ($affId === '') {
            throw new LettreVoitureException('TOUR_NOT_FOUND', 'Aucune tournée affectée : la lettre de voiture n’est pas disponible.', 404);
        }
        $aff = $this->ligne(
            'SELECT a.*, tt.nom AS tournee_type_nom FROM affectations a
             JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.id = ?',
            [$this->entrepriseId, $affId]
        );
        if ($aff === null) {
            throw new LettreVoitureException('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
        }
        // Un chauffeur n'accède qu'à ses propres tournées ; le préparateur à rien (contrôle serveur).
        if ($role === 'chauffeur' && (string) $aff['chauffeur_id'] !== $utilisateurId) {
            throw new LettreVoitureException('FORBIDDEN', 'Cette tournée ne fait pas partie de vos tournées.', 403);
        }
        if (!in_array($role, ['chauffeur', 'admin', 'dispatcher'], true)) {
            throw new LettreVoitureException('FORBIDDEN', 'Action non autorisée pour votre rôle.', 403);
        }
        if ($tournee === null) {
            $tournee = $this->ligne('SELECT * FROM tournees WHERE entreprise_id = ? AND affectation_id = ? ORDER BY cree_le DESC LIMIT 1', [$this->entrepriseId, $affId]);
        }

        return ['aff' => $aff, 'tournee' => $tournee];
    }

    /**
     * Points de la tournée dans l'ordre de passage : ceux du lot 2 (lieuxEffectifs avant le départ, arrêts ensuite).
     *
     * @return list<array<string, mixed>>
     */
    private function points(array $aff, ?array $tournee): array
    {
        $demarree = $tournee !== null && $tournee['depart_reel'] !== null;
        if ($demarree) {
            return $this->lignes(
                "SELECT a.id AS arret_id, a.lieu_id, a.statut, a.arrivee_reelle, a.fin_sur_place,
                        COALESCE(l.nom, a.lieu_nom) AS nom, l.numero, COALESCE(l.adresse, a.lieu_adresse) AS adresse
                 FROM arrets a LEFT JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
                 WHERE a.entreprise_id = ? AND a.tournee_id = ? ORDER BY a.position ASC",
                [$this->entrepriseId, (string) $tournee['id']]
            );
        }
        $lieux = (new PointsAffectationRepository($this->pdo, $this->entrepriseId))->lieuxEffectifs([$aff])[(string) $aff['id']] ?? [];

        return array_map(static fn (array $l): array => [
            'arret_id' => null, 'lieu_id' => (string) $l['id'], 'statut' => 'prevu', 'arrivee_reelle' => null, 'fin_sur_place' => null,
            'nom' => (string) $l['nom'], 'numero' => $l['numero'] ?? null, 'adresse' => (string) $l['adresse'],
        ], $lieux);
    }

    /**
     * Quantité de cagettes et son origine : saisie > chargement > journal des déplacements > préparation.
     *
     * @return array{cagettes: ?int, source: ?string}
     */
    private function cagettes(array $aff, ?array $tournee, array $point, array $quantites): array
    {
        $lieuId = (string) $point['lieu_id'];
        $saisie = $quantites[$lieuId]['cagettes'] ?? null;
        if ($saisie !== null && $saisie !== '' && is_numeric($saisie)) {
            return ['cagettes' => max(0, (int) $saisie), 'source' => 'saisie'];
        }
        try {
            if ($tournee !== null && $point['arret_id'] !== null) {
                $r = $this->ligne(
                    'SELECT cc.nombre FROM chargement_cagettes cc JOIN chargements c ON c.id = cc.chargement_id AND c.entreprise_id = ?
                     WHERE c.tournee_id = ? AND c.type = \'depart\' AND cc.arret_id = ?',
                    [$this->entrepriseId, (string) $tournee['id'], (string) $point['arret_id']]
                );
                if ($r !== null) {
                    return ['cagettes' => (int) $r['nombre'], 'source' => 'chargement'];
                }
            }
            $r = $this->ligne(
                'SELECT cagettes FROM points_deplacements WHERE entreprise_id = ? AND lieu_id = ? AND cagettes IS NOT NULL
                 AND (affectation_source_id = ? OR affectation_cible_id = ?) ORDER BY cree_le DESC LIMIT 1',
                [$this->entrepriseId, $lieuId, (string) $aff['id'], (string) $aff['id']]
            );
            if ($r !== null) {
                return ['cagettes' => (int) $r['cagettes'], 'source' => 'deplacement'];
            }
            $r = $this->ligne(
                'SELECT cagettes FROM preparations WHERE entreprise_id = ? AND affectation_id = ? AND lieu_id = ? AND date = ? AND cagettes IS NOT NULL',
                [$this->entrepriseId, (string) $aff['id'], $lieuId, (string) $aff['date']]
            );
            if ($r !== null) {
                return ['cagettes' => (int) $r['cagettes'], 'source' => 'preparation'];
            }
        } catch (\PDOException) {
            // tables absentes (migrations 020 / 023 non passées) : quantité inconnue
        }

        return ['cagettes' => null, 'source' => null];
    }

    /** @return array{nombre: int, poids_kg: ?float}|null null sans colis (ou sans la migration 026) */
    private function colisDuPoint(string $lieuId, string $date): ?array
    {
        try {
            $r = $this->ligne(
                "SELECT COUNT(*) AS total,
                        SUM(statut <> 'manquant') AS n,
                        SUM(statut <> 'manquant' AND poids_g IS NOT NULL) AS peses,
                        SUM(IF(statut <> 'manquant', poids_g, 0)) AS grammes
                 FROM unites WHERE entreprise_id = ? AND lieu_id = ? AND date = ?",
                [$this->entrepriseId, $lieuId, $date]
            );
        } catch (\PDOException) {
            return null;
        }
        if ((int) ($r['total'] ?? 0) === 0) {
            return null;
        }
        $n = (int) $r['n'];

        return ['nombre' => $n, 'poids_kg' => $n > 0 && (int) $r['peses'] === $n ? round((int) $r['grammes'] / 1000, 1) : null];
    }

    /** @param list<array<string, mixed>> $points */
    private function aDesColis(array $points, string $date): bool
    {
        foreach ($points as $p) {
            if ($this->colisDuPoint((string) $p['lieu_id'], $date) !== null) {
                return true;
            }
        }

        return false;
    }

    // ------------------------------------------------------------------ Aperçu et génération

    /**
     * @param array<string, mixed> $demande
     * @return array{donnees: array<string, mixed>, manquants: list<array<string, mixed>>, affectation: array<string, mixed>, tournee: array<string, mixed>|null}
     */
    public function apercu(array $demande, string $role, string $utilisateurId, array $quantites = []): array
    {
        $type = ($demande['type'] ?? 'tournee') === 'point' ? 'point' : 'tournee';
        ['aff' => $aff, 'tournee' => $tournee] = $this->resoudre($demande, $role, $utilisateurId);
        $lieuDemande = is_string($demande['lieu_id'] ?? null) ? trim((string) $demande['lieu_id']) : '';
        $points = $this->points($aff, $tournee);
        if ($type === 'point') {
            $points = array_values(array_filter($points, static fn (array $p): bool => (string) $p['lieu_id'] === $lieuDemande));
            if ($points === []) {
                throw new LettreVoitureException('POINT_INTROUVABLE', 'Ce point ne fait pas partie de la tournée.', 404);
            }
        }
        if ($points === []) {
            throw new LettreVoitureException('TOUR_VIDE', 'La tournée ne contient aucun point.', 422);
        }
        $chauffeurId = (string) $aff['chauffeur_id'];
        $p = $this->profil($chauffeurId)['effectif'];
        $manquants = [];
        $exiger = function (string $champ, string $libelle) use ($p, &$manquants): void {
            if (!isset($p[$champ]) || $p[$champ] === null || trim((string) $p[$champ]) === '') {
                $manquants[] = ['champ' => $champ, 'libelle' => $libelle, 'ou' => 'profil'];
            }
        };
        $exiger('societe_nom', 'Nom du transporteur');
        $exiger('societe_adresse', 'Adresse du transporteur');
        $exiger('societe_cp', 'Code postal du transporteur');
        $exiger('societe_ville', 'Ville du transporteur');
        if (empty($p['societe_siren']) && empty($p['societe_tva'])) {
            $manquants[] = ['champ' => 'societe_siren', 'libelle' => 'SIREN ou numéro de TVA du transporteur', 'ou' => 'profil'];
        }
        $exiger('expediteur_nom', 'Nom de l’expéditeur');
        $exiger('chargement_adresse', 'Adresse de chargement');
        if (!$this->aDesColis($points, substr((string) $aff['date'], 0, 10))) {
            $exiger('marchandise_nature', 'Nature de la marchandise');
        }
        $exiger('conducteur_nom', 'Nom du conducteur');
        $exiger('immatriculation', 'Immatriculation du véhicule');

        $dest = [];
        $avecColis = false;
        // Unité comptée : celle de l'activité de la tournée, sinon de l'entreprise.
        $activite = $tournee['activite'] ?? $this->ligne('SELECT activite FROM entreprises WHERE id = ?', [$this->entrepriseId])['activite'] ?? null;
        $definition = ConfigurationLivraison::definitionPour($this->pdo, $this->entrepriseId, $activite);
        $totalCagettes = 0;
        $totalPoids = 0.0;
        $poidsConnu = true;
        foreach ($points as $pt) {
            $lieuId = (string) $pt['lieu_id'];
            $cagInfo = $this->cagettes($aff, $tournee, $pt, $quantites);
            $nb = $cagInfo['cagettes'];
            $cagSource = $cagInfo['source'];
            $poids = $quantites[$lieuId]['poids_kg'] ?? null;
            $poids = ($poids !== null && $poids !== '' && is_numeric($poids)) ? round((float) $poids, 1) : null;
            // V1.7.0.1 : les colis du point donnent la quantité et le poids ; la saisie reste prioritaire.
            $colis = $this->colisDuPoint($lieuId, substr((string) $aff['date'], 0, 10));
            if ($colis !== null) {
                $avecColis = true;
                if ($cagSource !== 'saisie') {
                    [$nb, $cagSource] = [$colis['nombre'], 'colis'];
                }
                $poids ??= $colis['poids_kg'];
            }
            if ($nb === null) {
                $manquants[] = ['champ' => 'cagettes', 'libelle' => 'Nombre de ' . $definition['unite']['pluriel'] . ' pour ' . $pt['nom'], 'ou' => 'quantite', 'lieu_id' => $lieuId];
            } else {
                $totalCagettes += $nb;
            }
            if ($poids === null) {
                $poidsConnu = false;
            } else {
                $totalPoids += $poids;
            }
            if (trim((string) ($pt['adresse'] ?? '')) === '') {
                $manquants[] = ['champ' => 'adresse', 'libelle' => 'Adresse de déchargement de ' . $pt['nom'], 'ou' => 'point', 'lieu_id' => $lieuId];
            }
            $dest[] = [
                'lieu_id' => $lieuId,
                'numero' => $pt['numero'] !== null && $pt['numero'] !== '' ? (string) $pt['numero'] : null,
                'nom' => (string) $pt['nom'],
                'adresse' => (string) ($pt['adresse'] ?? ''),
                'cagettes' => $nb,
                'cagettes_source' => $cagSource,
                'poids_kg' => $poids,
                'produits' => $this->produitsDuPoint((string) $aff['id'], $lieuId, substr((string) $aff['date'], 0, 10)),
            ];
        }

        // Prise en charge : fin du chargement validé, sinon départ réel, sinon prévu (avec mention « prévue »).
        $prise = null;
        $prevue = false;
        if ($tournee !== null) {
            try {
                $c = $this->ligne("SELECT fin FROM chargements WHERE entreprise_id = ? AND tournee_id = ? AND type = 'depart' AND statut = 'valide' AND fin IS NOT NULL", [$this->entrepriseId, (string) $tournee['id']]);
                $prise = $c['fin'] ?? null;
            } catch (\PDOException) {
                $prise = null;
            }
            $prise ??= $tournee['depart_reel'] ?? null;
        }
        if ($prise === null) {
            $prevue = true;
            $heure = $aff['depart_prevu'] !== null ? substr((string) $aff['depart_prevu'], 0, 5) . ':00' : '00:00:00';
            $prise = substr((string) $aff['date'], 0, 10) . ' ' . $heure;
        }

        $donnees = [
            'type' => $type,
            'date_transport' => substr((string) $aff['date'], 0, 10),
            'tournee_nom' => (string) $aff['tournee_type_nom'],
            'prise_en_charge' => ['at' => (string) $prise, 'prevue' => $prevue],
            'transporteur' => [
                'nom' => $p['societe_nom'] ?? null, 'adresse' => $p['societe_adresse'] ?? null, 'cp' => $p['societe_cp'] ?? null,
                'ville' => $p['societe_ville'] ?? null, 'siren' => $p['societe_siren'] ?? null, 'tva' => $p['societe_tva'] ?? null,
                'licence' => $p['societe_licence'] ?? null, 'telephone' => $p['societe_telephone'] ?? null, 'email' => $p['societe_email'] ?? null,
            ],
            'expediteur' => ['nom' => $p['expediteur_nom'] ?? null, 'adresse_chargement' => $p['chargement_adresse'] ?? null],
            'conducteur' => ['nom' => $p['conducteur_nom'] ?? null, 'prenom' => $p['conducteur_prenom'] ?? null, 'telephone' => $p['conducteur_telephone'] ?? null],
            'vehicule' => [
                'immatriculation' => $p['immatriculation'] ?? null, 'modele' => $p['marque_modele'] ?? null, 'type' => $p['type_vehicule'] ?? null,
                'remorque' => $p['remorque_immatriculation'] ?? null, 'ptac_kg' => $p['ptac_kg'] ?? null, 'charge_utile_kg' => $p['charge_utile_kg'] ?? null,
                'temperature' => $p['temperature_consigne'] ?? null,
            ],
            'nature' => $p['marchandise_nature'] ?? null,
            'destinataires' => $dest,
            'total_cagettes' => $totalCagettes,
            'total_poids_kg' => $poidsConnu ? round($totalPoids, 1) : null,
        ];
        // Seulement quand le texte change : les lettres déjà établies restent identiques.
        if (empty($definition['enseigne'])) {
            $donnees['numero_libelle'] = 'Point';
        }
        if ($definition['unite']['nature'] === 'palette') {
            $donnees['unite'] = 'palettes';
            if ($avecColis) {
                $donnees['nature'] = trim((string) ($donnees['nature'] ?? '')) !== '' ? $donnees['nature'] : 'Palettes';
            }
            $avecColis = false;
        }
        if (!$avecColis && $definition['unite']['nature'] === 'colis') {
            $donnees['unite'] = 'colis';
        }
        if ($avecColis) {
            $donnees['unite'] = 'colis';
            $donnees['nature'] = trim((string) ($donnees['nature'] ?? '')) !== '' ? $donnees['nature'] : 'Colis';
        }

        return [
            'donnees' => $donnees,
            'manquants' => $manquants,
            'empreinte' => self::empreinte($donnees),
            'affectation_id' => (string) $aff['id'],
            'livraisons' => $this->livraisonsPubliques(['tournee_id' => $tournee['id'] ?? null, 'affectation_id' => (string) $aff['id']], $donnees),
            'affectation' => $aff,
            'tournee' => $tournee,
        ];
    }

    private static function empreinte(array $donnees): string
    {
        $norm = $donnees;
        // Le passage de l'heure prévue à l'heure réelle de prise en charge ne doit pas déclencher l'alerte seul.
        unset($norm['prise_en_charge']);
        // L'origine des cagettes (préparation vs chargement) n'est pas un changement de quantité.
        if (isset($norm['destinataires']) && is_array($norm['destinataires'])) {
            foreach ($norm['destinataires'] as $i => $d) {
                if (is_array($d)) {
                    unset($norm['destinataires'][$i]['cagettes_source']);
                }
            }
        }

        return sha1((string) json_encode($norm, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @param array<string, mixed> $demande
     * @return array<string, mixed> la lettre (identique si les données n'ont pas changé)
     */
    public function generer(array $demande, string $role, string $utilisateurId, array $quantites = []): array
    {
        $ap = $this->apercu($demande, $role, $utilisateurId, $quantites);
        if ($ap['manquants'] !== []) {
            throw new LettreVoitureException('LV_INCOMPLETE', 'Il manque des informations obligatoires pour établir la lettre de voiture.', 422, ['manquants' => $ap['manquants']]);
        }
        $aff = $ap['affectation'];
        $tournee = $ap['tournee'];
        $donnees = $ap['donnees'];
        $empreinte = self::empreinte($donnees);
        $type = $donnees['type'];
        $lieuId = $type === 'point' ? (string) $donnees['destinataires'][0]['lieu_id'] : null;

        $this->pdo->beginTransaction();
        try {
            // Verrou par entreprise : numérotation sans doublon sous appels simultanés.
            $this->ligne('SELECT id FROM entreprises WHERE id = ? FOR UPDATE', [$this->entrepriseId]);
            $existante = $this->ligne(
                "SELECT * FROM lettres_voiture WHERE entreprise_id = ? AND affectation_id = ? AND type = ? AND ((? IS NULL AND lieu_id IS NULL) OR lieu_id = ?) AND statut = 'valide' ORDER BY etabli_le DESC LIMIT 1",
                [$this->entrepriseId, (string) $aff['id'], $type, $lieuId, $lieuId]
            );
            if ($existante !== null && (string) $existante['empreinte'] === $empreinte) {
                $this->pdo->commit();

                return $this->publique($existante);
            }
            $annee = date('Y');
            $dernier = $this->ligne(
                'SELECT MAX(CAST(SUBSTRING(numero, 9) AS UNSIGNED)) AS n FROM lettres_voiture WHERE entreprise_id = ? AND numero LIKE ?',
                [$this->entrepriseId, "LV-$annee-%"]
            );
            $numero = sprintf('LV-%s-%06d', $annee, ((int) ($dernier['n'] ?? 0)) + 1);
            $id = Repository::uuid();
            $donnees['numero'] = $numero;
            $donnees['date_etablissement'] = date('Y-m-d H:i:s');
            $this->pdo->prepare(
                'INSERT INTO lettres_voiture (id, entreprise_id, numero, type, tournee_id, affectation_id, arret_id, lieu_id, chauffeur_id, date_transport, donnees, empreinte, etabli_par)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $id, $this->entrepriseId, $numero, $type, $tournee['id'] ?? null, (string) $aff['id'],
                $type === 'point' ? $this->arretDuPoint($tournee, (string) $lieuId) : null, $lieuId, (string) $aff['chauffeur_id'],
                $donnees['date_transport'], json_encode($donnees, JSON_UNESCAPED_UNICODE), $empreinte, $utilisateurId,
            ]);
            if ($existante !== null) {
                $this->pdo->prepare("UPDATE lettres_voiture SET statut = 'remplacee', remplacee_par = ? WHERE entreprise_id = ? AND id = ?")
                    ->execute([$id, $this->entrepriseId, (string) $existante['id']]);
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        $this->noterReserves($tournee['id'] ?? null, $lieuId);

        return $this->publique($this->ligne('SELECT * FROM lettres_voiture WHERE entreprise_id = ? AND id = ?', [$this->entrepriseId, $id]) ?? []);
    }

    /** V1.7.0.4 — Les réserves déjà signées figurent sur la lettre qui vient d'être créée. */
    private function noterReserves(?string $tourneeId, ?string $lieuId): void
    {
        if ($tourneeId === null || !SignalementsRepository::reservesPretes($this->pdo)) {
            return;
        }
        $depot = SignalementsRepository::pourTournee($this->pdo, $this->entrepriseId, true);
        foreach ($this->reservesSignees($tourneeId) as $r) {
            if ($lieuId === null || $r['lieu_id'] === $lieuId) {
                $depot->noterLettre($r['id']);
            }
        }
    }

    /** @return list<array{id: string, lieu_id: string, libelle: string, code: string, description: string}> */
    private function reservesSignees(string $tourneeId): array
    {
        if (!SignalementsRepository::reservesPretes($this->pdo)) {
            return [];
        }

        return array_map(static fn (array $s): array => [
            'id' => (string) $s['id'],
            'lieu_id' => (string) $s['lieu_id'],
            'libelle' => (string) $s['motif'],
            'code' => implode(', ', json_decode((string) ($s['bacs'] ?? '[]'), true) ?: []),
            'description' => (string) $s['note'],
        ], $this->lignes(
            "SELECT s.id, a.lieu_id, s.motif, s.bacs, s.note FROM signalements s
             JOIN arrets a ON a.id = s.arret_id AND a.entreprise_id = s.entreprise_id
             WHERE s.entreprise_id = ? AND s.type = 'reserve' AND a.tournee_id = ? ORDER BY s.releve_le, s.id",
            [$this->entrepriseId, $tourneeId]
        ));
    }

    private function arretDuPoint(?array $tournee, string $lieuId): ?string
    {
        if ($tournee === null) {
            return null;
        }
        $r = $this->ligne('SELECT id FROM arrets WHERE entreprise_id = ? AND tournee_id = ? AND lieu_id = ? ORDER BY position LIMIT 1', [$this->entrepriseId, (string) $tournee['id'], $lieuId]);

        return $r !== null ? (string) $r['id'] : null;
    }

    /** @return array<string, mixed> */
    private function publique(array $l): array
    {
        $donnees = is_string($l['donnees'] ?? null) ? json_decode((string) $l['donnees'], true) : ($l['donnees'] ?? []);

        $pub = [
            'id' => (string) $l['id'],
            'numero' => (string) $l['numero'],
            'type' => (string) $l['type'],
            'statut' => (string) $l['statut'],
            'affectation_id' => isset($l['affectation_id']) && $l['affectation_id'] !== null ? (string) $l['affectation_id'] : null,
            'empreinte' => (string) ($l['empreinte'] ?? ''),
            'date_transport' => (string) $l['date_transport'],
            'etabli_le' => (string) $l['etabli_le'],
            'donnees' => is_array($donnees) ? $donnees : [],
        ];
        $pub['livraisons'] = $this->livraisonsPubliques($l, $pub['donnees']);

        return $pub;
    }

    /**
     * Produits de la commande d'un point (lignes de préparation), figés dans la lettre.
     *
     * @return list<array{libelle: string, code: ?string, quantite: int}>
     */
    private function produitsDuPoint(string $affectationId, string $lieuId, string $date): array
    {
        try {
            $rows = $this->lignes(
                'SELECT pl.libelle, pl.code_barres, pl.quantite
                 FROM preparations p JOIN preparation_lignes pl ON pl.preparation_id = p.id
                 WHERE p.entreprise_id = ? AND p.affectation_id = ? AND p.lieu_id = ? AND p.date = ?
                 ORDER BY pl.position',
                [$this->entrepriseId, $affectationId, $lieuId, $date]
            );
        } catch (\PDOException) {
            return [];
        }

        return array_map(static fn (array $r): array => [
            'libelle' => (string) $r['libelle'],
            'code' => $r['code_barres'] !== null ? (string) $r['code_barres'] : null,
            'quantite' => (int) $r['quantite'],
        ], $rows);
    }

    /** @return list<array<string, mixed>> */
    public function liste(array $demande, string $role, string $utilisateurId): array
    {
        ['aff' => $aff] = $this->resoudre($demande, $role, $utilisateurId);
        $rows = $this->lignes(
            'SELECT * FROM lettres_voiture WHERE entreprise_id = ? AND affectation_id = ? ORDER BY etabli_le DESC',
            [$this->entrepriseId, (string) $aff['id']]
        );

        return array_map(fn (array $l): array => $this->publique($l), $rows);
    }

    /**
     * Lettre pour le PDF / l'affichage, avec contrôle d'accès identique à medias.get (chauffeur : les siennes).
     *
     * @return array<string, mixed>
     */
    public function lettre(string $id, string $role, string $utilisateurId): array
    {
        if (!in_array($role, ['chauffeur', 'admin', 'dispatcher'], true)) {
            throw new LettreVoitureException('FORBIDDEN', 'Action non autorisée pour votre rôle.', 403);
        }
        $l = $this->ligne('SELECT * FROM lettres_voiture WHERE entreprise_id = ? AND id = ?', [$this->entrepriseId, $id]);
        if ($l === null) {
            throw new LettreVoitureException('LV_NOT_FOUND', 'Lettre de voiture introuvable.', 404);
        }
        if ($role === 'chauffeur' && (string) ($l['chauffeur_id'] ?? '') !== $utilisateurId) {
            throw new LettreVoitureException('FORBIDDEN', 'Accès refusé.', 403);
        }
        $pub = $this->publique($l);
        // Après livraison : heure, responsable et signature lus au moment de l'affichage (sans toucher à `donnees`).
        $pub['livraisons'] = $this->livraisonsDe($l, $pub['donnees']);

        return $pub;
    }

    /** @return array<string, array<string, mixed>> par lieu_id (version publique sans chemin disque) */
    private function livraisonsPubliques(array $l, array $donnees): array
    {
        $out = [];
        foreach ($this->livraisonsDe($l, $donnees) as $lieuId => $info) {
            $out[$lieuId] = [
                'heure' => $info['heure'],
                'responsable' => $info['responsable'],
                'livree' => $info['livree'],
                'signature_media_id' => $info['signature_media_id'] ?? null,
            ];
        }

        return $out;
    }

    /** @return array<string, array<string, mixed>> par lieu_id */
    private function livraisonsDe(array $l, array $donnees): array
    {
        $resultat = [];
        $tourneeId = isset($l['tournee_id']) && $l['tournee_id'] !== null ? (string) $l['tournee_id'] : null;
        if ($tourneeId === null && !empty($l['affectation_id'])) {
            $t = $this->ligne('SELECT id FROM tournees WHERE entreprise_id = ? AND affectation_id = ? ORDER BY cree_le DESC LIMIT 1', [$this->entrepriseId, (string) $l['affectation_id']]);
            $tourneeId = $t !== null ? (string) $t['id'] : null;
        }
        if ($tourneeId === null) {
            return $resultat;
        }
        try {
            $rows = $this->lignes(
                "SELECT a.lieu_id, a.fin_sur_place, a.arrivee_reelle, lv.statut, lv.verrouille_le, lv.responsable_nom, lv.id AS livraison_id
                 FROM arrets a LEFT JOIN livraisons lv ON lv.arret_id = a.id AND lv.entreprise_id = a.entreprise_id
                 WHERE a.entreprise_id = ? AND a.tournee_id = ?",
                [$this->entrepriseId, $tourneeId]
            );
        } catch (\PDOException) {
            return $resultat;
        }
        // Réserves lues au moment du PDF, comme la signature : ni dans `donnees`, ni dans l'empreinte.
        $reserves = [];
        foreach ($this->reservesSignees($tourneeId) as $reserve) {
            $reserves[$reserve['lieu_id']][] = $reserve;
        }
        foreach ($rows as $r) {
            $lieu = (string) $r['lieu_id'];
            $heure = $r['verrouille_le'] ?? $r['fin_sur_place'];
            if ($heure === null && ($r['statut'] ?? null) === null) {
                continue;
            }
            $signature = null;
            $signatureMediaId = null;
            if (!empty($r['livraison_id'])) {
                $m = $this->signatureDeReception((string) $r['livraison_id']);
                $chemin = is_string($m['chemin'] ?? null) ? str_replace('\\', '/', (string) $m['chemin']) : '';
                if ($chemin !== '' && !str_contains($chemin, '..') && $this->mediaRacine !== '' && is_file($this->mediaRacine . '/' . ltrim($chemin, '/'))) {
                    $signature = $this->mediaRacine . '/' . ltrim($chemin, '/');
                    $signatureMediaId = isset($m['id']) ? (string) $m['id'] : null;
                }
            }
            $resultat[$lieu] = [
                'heure' => $heure,
                'responsable' => $r['responsable_nom'] ?? null,
                'livree' => ($r['statut'] ?? null) === 'verrouillee' || $r['fin_sur_place'] !== null,
                'signature_fichier' => $signature,
                'signature_media_id' => $signatureMediaId,
                'reserves' => $reserves[$lieu] ?? [],
            ];
        }

        return $resultat;
    }

    /**
     * La signature du destinataire : celle dont l'action est du bloc « signature » de la définition
     * de la livraison, jamais celle d'un bac surveillé. Null tant qu'elle n'est pas reçue.
     *
     * @return array<string, mixed>|null
     */
    private function signatureDeReception(string $livraisonId): ?array
    {
        $proto = $this->ligne(
            'SELECT p.definition FROM livraisons l JOIN protocoles p ON p.id = l.protocole_id AND p.entreprise_id = l.entreprise_id
             WHERE l.entreprise_id = ? AND l.id = ?',
            [$this->entrepriseId, $livraisonId]
        );
        $definition = json_decode((string) ($proto['definition'] ?? ''), true);
        $filtres = [];
        $parametres = [$this->entrepriseId, $livraisonId];
        foreach (is_array($definition) ? $definition['etapes'] ?? [] : [] as $etape) {
            foreach ($etape['actions'] ?? [] as $action) {
                if (($action['bloc'] ?? '') === 'signature') {
                    $filtres[] = '(etape = ? AND action = ?)';
                    array_push($parametres, (string) ($etape['code'] ?? ''), (string) ($action['code'] ?? ''));
                }
            }
        }
        if ($filtres === []) {
            return null;
        }

        return $this->ligne(
            "SELECT id, chemin FROM medias WHERE entreprise_id = ? AND livraison_id = ? AND type = 'signature' AND chemin IS NOT NULL
             AND (" . implode(' OR ', $filtres) . ') ORDER BY pris_le DESC LIMIT 1',
            $parametres
        ) ?: null;
    }
}
