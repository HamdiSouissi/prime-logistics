<?php
declare(strict_types=1);

namespace PrimeLogistics\Repositories;

final class EntreprisesRepository extends Repository
{
    public function find(): ?array
    {
        return $this->fetchOne('SELECT * FROM entreprises WHERE id = ?', [$this->entreprise()]);
    }

    /** Réglages de l'entreprise (dépôt, durées, heure de départ habituelle). */
    public function saveSettings(array $settings): void
    {
        $this->run(
            'UPDATE entreprises SET
                depot_label = ?, depot_lat = ?, depot_lng = ?,
                retour_depot_defaut = ?, duree_magasin_min = ?,
                duree_boutique_min = ?, heure_depart_habituelle = ?
             WHERE id = ?',
            [
                $settings['depot_label'] ?? null,
                $settings['depot_lat'] ?? null,
                $settings['depot_lng'] ?? null,
                !empty($settings['retour_depot_defaut']) ? 1 : 0,
                (int) ($settings['duree_magasin_min'] ?? 20),
                (int) ($settings['duree_boutique_min'] ?? 10),
                $settings['heure_depart_habituelle'] ?? null,
                $this->entreprise(),
            ]
        );
    }

    public function create(string $id, string $nom): void
    {
        $this->run('INSERT INTO entreprises (id, nom) VALUES (?, ?)', [$id, $nom]);
    }
}
