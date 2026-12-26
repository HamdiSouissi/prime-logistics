<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class EntreprisesRepository extends Repository
{
    public function find(): ?array
    {
        return $this->fetchOne('SELECT * FROM entreprises WHERE id = ?', [$this->entreprise()]);
    }

    private const COLONNES_REGLAGES = [
        'depot_label',
        'depot_lat',
        'depot_lng',
        'retour_depot_defaut',
        'duree_magasin_min',
        'duree_boutique_min',
        'heure_depart_habituelle',
    ];

    /** Réglages de l'entreprise (dépôt, durées, heure de départ habituelle). */
    public function saveSettings(array $settings): void
    {
        $sets = [];
        $params = [];
        foreach (self::COLONNES_REGLAGES as $col) {
            if (!array_key_exists($col, $settings)) {
                continue;
            }
            $sets[] = "{$col} = ?";
            $params[] = match ($col) {
                'retour_depot_defaut' => !empty($settings[$col]) ? 1 : 0,
                'duree_magasin_min', 'duree_boutique_min' => (int) $settings[$col],
                default => $settings[$col],
            };
        }
        if ($sets === []) {
            return;
        }
        $params[] = $this->entreprise();
        $this->run(
            'UPDATE entreprises SET ' . implode(', ', $sets) . ' WHERE id = ?',
            $params
        );
    }

    public function create(string $id, string $nom): void
    {
        $this->run('INSERT INTO entreprises (id, nom) VALUES (?, ?)', [$id, $nom]);
    }

    public function definirActivite(?string $activite): void
    {
        $this->run(
            'UPDATE entreprises SET activite = ? WHERE id = ?',
            [$activite, $this->entreprise()]
        );
    }

    /** @param list<string> $motifsBl */
    public function saveParametresLivraison(array $motifsBl, int $photosConservationJ, ?int $fichesAns = null): void
    {
        // Colonne de la migration 029 : écrite seulement quand l'activité règle cette durée.
        if ($fichesAns !== null) {
            $this->run('UPDATE entreprises SET fiches_conservation_ans = ? WHERE id = ?', [$fichesAns, $this->entreprise()]);
        }
        $this->run(
            'UPDATE entreprises SET motifs_bl = ?, photos_conservation_j = ? WHERE id = ?',
            [
                json_encode(array_values($motifsBl), JSON_UNESCAPED_UNICODE),
                $photosConservationJ,
                $this->entreprise(),
            ]
        );
    }
}
