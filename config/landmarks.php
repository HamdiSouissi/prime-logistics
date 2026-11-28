<?php
declare(strict_types=1);

/**
 * Lieux de référence pour le filet de sécurité de la recherche.
 * Coordonnées relevées le 2026-11-28 :
 * - IGN / data.geopf.fr (géocodage, index poi) pour les terminaux et les gares ;
 * - OpenStreetMap / Nominatim pour les alias de gares quand IGN n'avait pas le POI.
 * Les libellés et coordonnées sont recopiés tels quels des réponses obtenues, jamais inventés.
 *
 * @return list<array{label:string, secondary:string, lat:float, lng:float, aliases:list<string>}>
 */
return static function (): array {
    return [
        // IGN : "Terminal 1" 77990 Mauregard, 2.541339 / 49.0136304 (Photon).
        ['label' => 'Terminal 1', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 77990 Mauregard', 'lat' => 49.0136304, 'lng' => 2.541339, 'aliases' => ['cdg terminal 1', 'cdg t1', 'paris charles de gaulle terminal 1']],
        // Photon : "Aéroport CDG Terminal 2A - 2C", 2.5643189 / 49.0033541.
        ['label' => 'Terminal 2A', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 93290 Tremblay-en-France', 'lat' => 49.0033541, 'lng' => 2.5643189, 'aliases' => ['cdg terminal 2a', 'cdg t2a']],
        // IGN : "Terminal 2b" 93290 Tremblay-en-France, 2.562066 / 49.004522.
        ['label' => 'Terminal 2B', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 93290 Tremblay-en-France', 'lat' => 49.004522, 'lng' => 2.562066, 'aliases' => ['cdg terminal 2b', 'cdg t2b']],
        // Photon : "Aéroport CDG Terminal 2C", 2.567398 / 49.003238.
        ['label' => 'Terminal 2C', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 93290 Tremblay-en-France', 'lat' => 49.003238, 'lng' => 2.567398, 'aliases' => ['cdg terminal 2c', 'cdg t2c']],
        // Photon : "Aéroport CDG Terminal 2D", 2.566434 / 49.0042844.
        ['label' => 'Terminal 2D', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 93290 Tremblay-en-France', 'lat' => 49.0042844, 'lng' => 2.566434, 'aliases' => ['cdg terminal 2d', 'cdg t2d']],
        // Photon : "Aéroport CDG Terminal 2E", 2.577904 / 49.0036549.
        ['label' => 'Terminal 2E', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 77990 Le Mesnil-Amelot', 'lat' => 49.0036549, 'lng' => 2.577904, 'aliases' => ['cdg terminal 2e', 'cdg t2e']],
        // Photon : "Aéroport CDG Terminal 2F", 2.577555 / 49.004997.
        ['label' => 'Terminal 2F', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 77990 Le Mesnil-Amelot', 'lat' => 49.004997, 'lng' => 2.577555, 'aliases' => ['cdg terminal 2f', 'cdg t2f']],
        // IGN : "Terminal 2g" 77290 Mitry-Mory, 2.602157 / 49.004755.
        ['label' => 'Terminal 2G', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 77290 Mitry-Mory', 'lat' => 49.004755, 'lng' => 2.602157, 'aliases' => ['cdg terminal 2g', 'cdg t2g']],
        // IGN : "Terminal 3" 77990 Le Mesnil-Amelot, 2.567131 / 49.012177.
        ['label' => 'Terminal 3', 'secondary' => 'Aéroport Paris-Charles de Gaulle, 77990 Le Mesnil-Amelot', 'lat' => 49.012177, 'lng' => 2.567131, 'aliases' => ['cdg terminal 3', 'cdg t3']],
        // IGN : "Aéroport de Paris-Charles de Gaulle", 2.566804 / 49.005212.
        ['label' => 'Aéroport Paris-Charles de Gaulle', 'secondary' => 'Roissy-en-France, 95700', 'lat' => 49.005212, 'lng' => 2.566804, 'aliases' => ['cdg', 'roissy', 'aéroport cdg', 'paris cdg']],
        // Photon : "Aéroport Orly 1", 2.3655 / 48.7274.
        ['label' => 'Orly 1', 'secondary' => 'Aéroport Paris-Orly, 94390 Paray-Vieille-Poste', 'lat' => 48.7274, 'lng' => 2.3655, 'aliases' => ['orly t1', 'orly terminal 1', 'aéroport orly 1']],
        // Photon : "Aéroport Orly 2", 2.3637 / 48.7269.
        ['label' => 'Orly 2', 'secondary' => 'Aéroport Paris-Orly, 94390 Paray-Vieille-Poste', 'lat' => 48.7269, 'lng' => 2.3637, 'aliases' => ['orly t2', 'orly terminal 2', 'aéroport orly 2']],
        // Photon : "Aéroport Orly 3", 2.37008 / 48.7286389.
        ['label' => 'Orly 3', 'secondary' => 'Aéroport Paris-Orly, 94390 Paray-Vieille-Poste', 'lat' => 48.7286389, 'lng' => 2.37008, 'aliases' => ['orly t3', 'orly terminal 3', 'aéroport orly 3']],
        // Photon : "Aéroport Orly 4", 2.3684 / 48.7258.
        ['label' => 'Orly 4', 'secondary' => 'Aéroport Paris-Orly, 94390 Paray-Vieille-Poste', 'lat' => 48.7258, 'lng' => 2.3684, 'aliases' => ['orly t4', 'orly terminal 4', 'aéroport orly 4']],
        // IGN : "Gare du Nord" 75010 Paris, 2.355257 / 48.880948.
        ['label' => 'Gare du Nord', 'secondary' => '75010 Paris', 'lat' => 48.880948, 'lng' => 2.355257, 'aliases' => ['gare de paris nord']],
        // IGN : "Gare de l Est" 75010 Paris, 2.359193 / 48.876915.
        ['label' => 'Gare de l’Est', 'secondary' => '75010 Paris', 'lat' => 48.876915, 'lng' => 2.359193, 'aliases' => ['gare de paris est']],
        // IGN : "Gare de Lyon" 75012 Paris, 2.373676 / 48.844332.
        ['label' => 'Gare de Lyon', 'secondary' => '75012 Paris', 'lat' => 48.844332, 'lng' => 2.373676, 'aliases' => ['gare de paris lyon']],
        // IGN : "Gare d Austerlitz" 75013 Paris, 2.365065 / 48.842217.
        ['label' => 'Gare d’Austerlitz', 'secondary' => '75013 Paris', 'lat' => 48.842217, 'lng' => 2.365065, 'aliases' => ['gare de paris austerlitz']],
        // IGN : "Gare Montparnasse" 75015 Paris, 2.321463 / 48.841181.
        ['label' => 'Gare Montparnasse', 'secondary' => '75015 Paris', 'lat' => 48.841181, 'lng' => 2.321463, 'aliases' => ['gare de paris montparnasse']],
        // IGN : "Gare Saint-Lazare" 75008 Paris, 2.325274 / 48.875671.
        ['label' => 'Gare Saint-Lazare', 'secondary' => '75008 Paris', 'lat' => 48.875671, 'lng' => 2.325274, 'aliases' => ['gare de paris saint lazare']],
        // OSM/Nominatim : train_station, 48.8383999 / 2.3838260.
        ['label' => 'Gare de Bercy', 'secondary' => 'Boulevard de Bercy, 75012 Paris', 'lat' => 48.8383999, 'lng' => 2.383826, 'aliases' => ['gare de paris bercy']],
    ];
};
