<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

use PrimeLogistics\Services\Livraison\Activites;

/**
 * V1.7.0.3 — Signalements (température hors plage, scellé rompu ou absent) et leur suivi.
 * Le suivi est en ajout seul : aucune ligne n'est modifiée ni supprimée.
 */
final class SignalementsRepository extends Repository
{
    public const PAR_PAGE = 30;
    public const FAMILLE_SIGNALEMENTS = 'signalements';
    public const FAMILLE_RESERVES = 'reserves';
    public const FAMILLE_ECARTS = 'ecarts';

    private string $famille = self::FAMILLE_SIGNALEMENTS;

    /**
     * V1.7.0.5 — Famille nommée choisie par le serveur d'après l'activité :
     * « signalements » (température/scellé), « reserves » (palettes) ou « ecarts » (dépôt collecte).
     */
    public static function pourActivite(\PDO $pdo, string $entrepriseId): self
    {
        $repo = new self($pdo, $entrepriseId);
        $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
        $def = Activites::pourEntreprise($pdo, $entrepriseId, $entreprise['activite'] ?? null);
        if (!empty($def['modules']['reserves'])) {
            $repo->famille = self::FAMILLE_RESERVES;
        } elseif (!empty($def['modules']['demandes'])) {
            $repo->famille = self::FAMILLE_ECARTS;
        } else {
            $repo->famille = self::FAMILLE_SIGNALEMENTS;
        }

        return $repo;
    }

    /** Même chose pour une famille déjà connue (fiche d'une tournée ancienne). */
    public static function pourTournee(\PDO $pdo, string $entrepriseId, bool|string $famille): self
    {
        $repo = new self($pdo, $entrepriseId);
        if (is_bool($famille)) {
            $repo->famille = $famille ? self::FAMILLE_RESERVES : self::FAMILLE_SIGNALEMENTS;
        } elseif (in_array($famille, [self::FAMILLE_SIGNALEMENTS, self::FAMILLE_RESERVES, self::FAMILLE_ECARTS], true)) {
            $repo->famille = $famille;
        }

        return $repo;
    }

    public function famille(): string
    {
        return $this->famille;
    }

    public function estReserves(): bool
    {
        return $this->famille === self::FAMILLE_RESERVES;
    }

    public function estEcarts(): bool
    {
        return $this->famille === self::FAMILLE_ECARTS;
    }

    /** La ligne appartient-elle à la famille de ce dépôt ? */
    public function deLaFamille(array $s): bool
    {
        $type = (string) ($s['type'] ?? '');

        return match ($this->famille) {
            self::FAMILLE_RESERVES => $type === 'reserve',
            self::FAMILLE_ECARTS => $type === 'ecart',
            default => in_array($type, ['temperature', 'scelle'], true),
        };
    }

    private function filtreFamille(): string
    {
        return match ($this->famille) {
            self::FAMILLE_RESERVES => "type = 'reserve'",
            self::FAMILLE_ECARTS => "type = 'ecart'",
            default => "type IN ('temperature', 'scelle')",
        };
    }

    public function trouver(string $id): ?array
    {
        return $this->fetchOne('SELECT * FROM signalements WHERE entreprise_id = ? AND id = ?', [$this->entreprise(), $id]);
    }

    /** L'identifiant est-il déjà pris, toutes entreprises confondues ? */
    public function idPris(string $id): bool
    {
        return $this->fetchOne('SELECT 1 AS n FROM signalements WHERE id = ?', [$id]) !== null;
    }

    /** @param array<string, mixed> $s colonnes => valeurs (noms fixés par le code appelant) */
    public function creer(array $s): void
    {
        $s['entreprise_id'] = $this->entreprise();
        $this->run(
            'INSERT INTO signalements (' . implode(', ', array_keys($s)) . ') VALUES (' . implode(', ', array_fill(0, count($s), '?')) . ')',
            array_values($s)
        );
    }

    /** @param array{valeur: ?string, decision: ?string, note: ?string, bacs: string, media_id: ?string} $s */
    public function corriger(string $id, array $s): void
    {
        $this->run(
            "UPDATE signalements SET valeur = ?, decision = ?, note = ?, bacs = ?, media_id = COALESCE(?, media_id)
             WHERE entreprise_id = ? AND id = ? AND statut <> 'clos'",
            [$s['valeur'], $s['decision'], $s['note'], $s['bacs'], $s['media_id'], $this->entreprise(), $id]
        );
    }

    public function ajouterSuivi(string $signalementId, string $genre, ?string $auteur, ?string $detail, ?string $faitLe = null): void
    {
        $this->run(
            'INSERT INTO signalements_suivi (id, signalement_id, entreprise_id, genre, auteur_nom, detail, fait_le) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [self::uuid(), $signalementId, $this->entreprise(), $genre, $auteur === null ? null : mb_substr($auteur, 0, 120),
                $detail === null ? null : mb_substr($detail, 0, 200), $faitLe ?? date('Y-m-d H:i:s')]
        );
    }

    /** « Ajoutée à la lettre de voiture » : une seule fois par réserve. */
    public function noterLettre(string $signalementId): void
    {
        foreach ($this->suivi($signalementId) as $ligne) {
            if ($ligne['genre'] === 'lettre') {
                return;
            }
        }
        $this->ajouterSuivi($signalementId, 'lettre', null, 'Ajoutée à la lettre de voiture');
    }

    /** @return array<string, ?string> signataire de chaque réserve, par identifiant */
    public function signataires(): array
    {
        return array_column($this->fetchAll(
            "SELECT signalement_id, auteur_nom FROM signalements_suivi WHERE entreprise_id = ? AND genre = 'signe'",
            [$this->entreprise()]
        ), 'auteur_nom', 'signalement_id');
    }

    /** Migration 030 passée ? Sans elle, aucune réserve n'est écrite (et rien n'échoue). */
    public static function reservesPretes(\PDO $pdo): bool
    {
        static $pretes = null;
        if ($pretes === null) {
            $st = $pdo->query("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements' AND COLUMN_NAME = 'motif'");
            $pretes = (int) $st->fetchColumn() === 1;
        }

        return $pretes;
    }

    /** @return list<array<string, mixed>> */
    public function suivi(string $signalementId): array
    {
        return $this->fetchAll(
            "SELECT genre, auteur_nom, detail, fait_le FROM signalements_suivi WHERE entreprise_id = ? AND signalement_id = ?
             ORDER BY fait_le, FIELD(genre, 'signale', 'prevenu', 'ouvert', 'corrige', 'signe', 'lettre', 'retrouve', 'clos')",
            [$this->entreprise(), $signalementId]
        );
    }

    /** Première ouverture : « nouveau » devient « en cours ». */
    public function ouvrir(string $id, string $auteur): void
    {
        $change = $this->run(
            "UPDATE signalements SET statut = 'en_cours' WHERE entreprise_id = ? AND id = ? AND statut = 'nouveau'",
            [$this->entreprise(), $id]
        )->rowCount();
        if ($change === 1) {
            $this->ajouterSuivi($id, 'ouvert', $auteur, null);
        }
    }

    public function clore(string $id, string $suite, string $auteur): bool
    {
        $fait = $this->run(
            "UPDATE signalements SET statut = 'clos', suite = ?, clos_le = NOW(), clos_par_nom = ? WHERE entreprise_id = ? AND id = ? AND statut <> 'clos'",
            [$suite, mb_substr($auteur, 0, 120), $this->entreprise(), $id]
        )->rowCount() === 1;
        if ($fait) {
            $this->ajouterSuivi($id, 'clos', $auteur, $suite);
        }

        return $fait;
    }

    /** À traiter d'abord, puis les clos ; les plus récents en tête. @return list<array<string, mixed>> */
    public function liste(int $page): array
    {
        return $this->fetchAll(
            'SELECT * FROM signalements WHERE entreprise_id = ? AND ' . $this->filtreFamille() . " ORDER BY (statut = 'clos'), releve_le DESC, id LIMIT "
            . self::PAR_PAGE . ' OFFSET ' . max(0, $page - 1) * self::PAR_PAGE,
            [$this->entreprise()]
        );
    }

    /** @return list<array<string, mixed>> */
    public function tous(): array
    {
        return $this->fetchAll('SELECT * FROM signalements WHERE entreprise_id = ? AND ' . $this->filtreFamille() . ' ORDER BY releve_le DESC LIMIT 5000', [$this->entreprise()]);
    }

    /** @return array{total: int, a_traiter: int, nouveaux: int} */
    public function compteurs(): array
    {
        $l = $this->fetchOne(
            "SELECT COUNT(*) AS total, COALESCE(SUM(statut <> 'clos'), 0) AS a_traiter, COALESCE(SUM(statut = 'nouveau'), 0) AS nouveaux
             FROM signalements WHERE entreprise_id = ? AND " . $this->filtreFamille(),
            [$this->entreprise()]
        ) ?? [];

        return ['total' => (int) ($l['total'] ?? 0), 'a_traiter' => (int) ($l['a_traiter'] ?? 0), 'nouveaux' => (int) ($l['nouveaux'] ?? 0)];
    }

    /**
     * Signalements des tournées données, plus tous ceux encore « nouveaux » (En direct).
     *
     * @param list<string> $tourneeIds
     * @return list<array<string, mixed>>
     */
    public function duJour(array $tourneeIds): array
    {
        $condition = "statut = 'nouveau'";
        if ($tourneeIds !== []) {
            $condition .= ' OR tournee_id IN (' . implode(', ', array_fill(0, count($tourneeIds), '?')) . ')';
        }

        return $this->fetchAll(
            'SELECT * FROM signalements WHERE entreprise_id = ? AND ' . $this->filtreFamille() . ' AND (' . $condition . ') ORDER BY releve_le DESC LIMIT 200',
            [$this->entreprise(), ...$tourneeIds]
        );
    }

    /**
     * V1.7.0.4 — Codes des palettes réservées dans les tournées d'une date : un par réserve, sans pagination.
     *
     * @return list<string>
     */
    public function codesReserves(string $date): array
    {
        $lignes = $this->fetchAll(
            "SELECT s.bacs FROM signalements s JOIN tournees t ON t.id = s.tournee_id AND t.entreprise_id = s.entreprise_id
             WHERE s.entreprise_id = ? AND s.type = 'reserve' AND t.date = ?",
            [$this->entreprise(), $date]
        );
        $codes = [];
        foreach ($lignes as $l) {
            foreach (json_decode((string) ($l['bacs'] ?? '[]'), true) ?: [] as $code) {
                $codes[] = (string) $code;
            }
        }

        return $codes;
    }

    /**
     * Fiche d'une livraison : les signalements de l'arrêt, plus ceux du chargement de la tournée
     * (l'appelant garde ceux qui concernent les bacs de l'arrêt).
     *
     * @return list<array<string, mixed>>
     */
    public function pourFiche(string $arretId, string $tourneeId): array
    {
        return $this->fetchAll(
            'SELECT * FROM signalements WHERE entreprise_id = ? AND ' . $this->filtreFamille() . " AND (arret_id = ? OR (tournee_id = ? AND moment = 'chargement'))
             ORDER BY releve_le",
            [$this->entreprise(), $arretId, $tourneeId]
        );
    }

    public static function tablePresente(\PDO $pdo): bool
    {
        static $presente = null;
        if ($presente === null) {
            $st = $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements'");
            $presente = (int) $st->fetchColumn() === 1;
        }

        return $presente;
    }

    /** Forme envoyée au bureau. @return array<string, mixed> */
    public static function vue(array $s): array
    {
        $nombre = static fn (mixed $v): ?float => $v === null ? null : (float) $v;

        return [
            'id' => (string) $s['id'],
            'type' => (string) $s['type'],
            'motif' => $s['motif'] ?? null,
            'moment' => (string) $s['moment'],
            'statut' => (string) $s['statut'],
            'tournee_id' => $s['tournee_id'],
            'arret_id' => $s['arret_id'],
            'chauffeur_id' => $s['chauffeur_id'],
            'media_id' => $s['media_id'],
            'lieu_nom' => $s['lieu_nom'],
            'tournee_nom' => $s['tournee_nom'],
            'chauffeur_nom' => $s['chauffeur_nom'],
            'arret_position' => $s['arret_position'] === null ? null : (int) $s['arret_position'],
            'zone' => $s['zone'],
            'zone_libelle' => $s['zone_libelle'],
            'seuil_min' => $nombre($s['seuil_min']),
            'seuil_max' => $nombre($s['seuil_max']),
            'valeur' => $nombre($s['valeur']),
            'bacs' => json_decode((string) ($s['bacs'] ?? '[]'), true) ?: [],
            'decision' => $s['decision'],
            'note' => $s['note'],
            'releve_le' => (string) $s['releve_le'],
            'suite' => $s['suite'],
            'clos_le' => $s['clos_le'],
            'clos_par_nom' => $s['clos_par_nom'],
        ];
    }
}
