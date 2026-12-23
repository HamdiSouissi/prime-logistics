<?php
declare(strict_types=1);

/** Configuration de test sans base, inscriptions ouvertes (l'API est simulée par la suite JS). */
$c = require __DIR__ . '/config-sans-db.php';
$c['inscription']['ouverte'] = true;

return $c;
