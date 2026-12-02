<?php
declare(strict_types=1);

/**
 * Modèle de configuration, sans secret.
 * Copier vers config/config.php puis renseigner les clés côté serveur uniquement.
 * Le bloc `db` est facultatif : absent, l'application fonctionne comme la V1.1,
 * sans compte et sans écran de connexion.
 */
return [
    'db' => [
        'host' => '127.0.0.1',
        'port' => 3306,
        'name' => 'prime_logistics',
        'user' => 'root',
        'password' => '',
    ],
    // … le reste de la configuration est copié depuis le config.example.php de la V1.1
    // (app, nominatim, photon, osrm, prediction, optimizer, map, ai, rate_limit, traffic).
];
